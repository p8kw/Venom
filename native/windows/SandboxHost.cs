// Venom sandbox host for Windows.
//
// Compiled locally by src/security/sandbox/windows.js with the csc.exe that ships
// with Windows, so no prebuilt binary is ever distributed or downloaded.
//
//   SandboxHost.exe register <containerName>     create the profile, print its SID
//   SandboxHost.exe unregister <containerName>   delete the profile
//   SandboxHost.exe run  <containerName> <memoryLimitBytes> <normal|background> <workingDirectory> <program> [args...]
//   SandboxHost.exe amsi
//
// "run" starts the program inside a low privilege AppContainer without any network
// or file capability, inside a job object that caps memory, forbids
// child processes and kills the program when this host goes away.
//
// "amsi" hands in-memory buffers to the antivirus registered with Windows.

using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;

internal static class SandboxHost
{
    private const int ExitUsage = 64;
    private const int ExitFailure = 70;

    // Windows rewrites LOCALAPPDATA, TEMP and TMP to the private folder of the container and refuses to start without them.
    private static readonly string[] AllowedEnvironment = { "SystemRoot", "LOCALAPPDATA", "TEMP", "TMP", "USERPROFILE", "NODE_NO_WARNINGS", "UV_THREADPOOL_SIZE" };

    private static int Main(string[] args)
    {
        try
        {
            if (args.Length == 2 && args[0] == "register")
            {
                Console.Out.Write(Register(args[1]).Value);
                return 0;
            }
            if (args.Length == 2 && args[0] == "unregister")
            {
                Marshal.ThrowExceptionForHR(DeleteAppContainerProfile(args[1]));
                return 0;
            }
            if (args.Length >= 6 && args[0] == "run")
            {
                string[] command = new string[args.Length - 5];
                Array.Copy(args, 5, command, 0, command.Length);
                return Run(args[1], ulong.Parse(args[2]), args[3] == "background", args[4], command);
            }
            if (args.Length == 1 && args[0] == "amsi")
            {
                return AmsiLoop();
            }
            Console.Error.WriteLine("SandboxHost: invalid arguments");
            return ExitUsage;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("SandboxHost: " + error.GetType().Name + ": " + error.Message);
            return ExitFailure;
        }
    }

    // ---------------------------------------------------------------- container

    private static SecurityIdentifier Register(string name)
    {
        IntPtr sid;
        int hr = CreateAppContainerProfile(name, name, "Isolated image decoder of Venom", IntPtr.Zero, 0, out sid);
        if (hr == HRESULT_ALREADY_EXISTS) hr = DeriveAppContainerSidFromAppContainerName(name, out sid);
        if (hr != 0) Marshal.ThrowExceptionForHR(hr);
        try { return new SecurityIdentifier(sid); }
        finally { FreeSid(sid); }
    }

    private static int Run(string container, ulong memoryLimit, bool background, string workingDirectory, string[] command)
    {
        IntPtr sid;
        int hr = DeriveAppContainerSidFromAppContainerName(container, out sid);
        if (hr != 0) Marshal.ThrowExceptionForHR(hr);

        IntPtr job = CreateLimitedJob(memoryLimit);
        IntPtr attributes = IntPtr.Zero;
        List<IntPtr> allocations = new List<IntPtr>();
        PROCESS_INFORMATION process = new PROCESS_INFORMATION();

        try
        {
            IntPtr[] handles = {
                GetStdHandle(STD_INPUT_HANDLE), GetStdHandle(STD_OUTPUT_HANDLE), GetStdHandle(STD_ERROR_HANDLE)
            };
            foreach (IntPtr handle in handles)
            {
                Check(SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT), "SetHandleInformation");
            }

            IntPtr size = IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero, 5, 0, ref size);
            attributes = Marshal.AllocHGlobal(size);
            Check(InitializeProcThreadAttributeList(attributes, 5, 0, ref size), "InitializeProcThreadAttributeList");

            SECURITY_CAPABILITIES capabilities = new SECURITY_CAPABILITIES();
            capabilities.AppContainerSid = sid;
            capabilities.Capabilities = AllocateCapability(allocations, "registryRead");
            capabilities.CapabilityCount = 1;
            IntPtr capabilitiesPointer = Allocate(allocations, Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));
            Marshal.StructureToPtr(capabilities, capabilitiesPointer, false);
            SetAttribute(attributes, PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES, capabilitiesPointer,
                Marshal.SizeOf(typeof(SECURITY_CAPABILITIES)));

            // Only the three pipes are inherited, never any other handle of the host.
            IntPtr handleList = Allocate(allocations, IntPtr.Size * handles.Length);
            for (int i = 0; i < handles.Length; i++) Marshal.WriteIntPtr(handleList, i * IntPtr.Size, handles[i]);
            SetAttribute(attributes, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, handleList, IntPtr.Size * handles.Length);

            // Low privilege container: ignore everything granted to ALL APPLICATION PACKAGES.
            IntPtr packagePolicy = Allocate(allocations, 4);
            Marshal.WriteInt32(packagePolicy, PROCESS_CREATION_ALL_APPLICATION_PACKAGES_OPT_OUT);
            SetAttribute(attributes, PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY, packagePolicy, 4);

            IntPtr childPolicy = Allocate(allocations, 4);
            Marshal.WriteInt32(childPolicy, PROCESS_CREATION_CHILD_PROCESS_RESTRICTED);
            SetAttribute(attributes, PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY, childPolicy, 4);

            IntPtr mitigation = Allocate(allocations, 8);
            Marshal.WriteInt64(mitigation,
                MITIGATION_EXTENSION_POINT_DISABLE | MITIGATION_IMAGE_LOAD_NO_REMOTE | MITIGATION_IMAGE_LOAD_NO_LOW_LABEL);
            SetAttribute(attributes, PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY, mitigation, 8);

            STARTUPINFOEX startup = new STARTUPINFOEX();
            startup.StartupInfo.cb = Marshal.SizeOf(typeof(STARTUPINFOEX));
            startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
            startup.StartupInfo.hStdInput = handles[0];
            startup.StartupInfo.hStdOutput = handles[1];
            startup.StartupInfo.hStdError = handles[2];
            startup.lpAttributeList = attributes;

            IntPtr environment = Allocate(allocations, BuildEnvironment());
            uint flags = EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT | CREATE_SUSPENDED |
                DETACHED_PROCESS | (background ? BELOW_NORMAL_PRIORITY_CLASS : NORMAL_PRIORITY_CLASS);

            Check(CreateProcess(command[0], new StringBuilder(QuoteCommand(command)), IntPtr.Zero, IntPtr.Zero, true,
                flags, environment, workingDirectory, ref startup, out process), "CreateProcess");

            if (!AssignProcessToJobObject(job, process.hProcess))
            {
                int code = Marshal.GetLastWin32Error();
                TerminateProcess(process.hProcess, ExitFailure);
                throw new Win32Exception(code, "AssignProcessToJobObject");
            }
            ResumeThread(process.hThread);

            // The host must not keep the pipes open, or the parent never sees end of stream.
            foreach (IntPtr handle in handles) CloseHandle(handle);

            WaitForSingleObject(process.hProcess, INFINITE);
            uint exitCode;
            GetExitCodeProcess(process.hProcess, out exitCode);
            return unchecked((int)exitCode);
        }
        finally
        {
            if (attributes != IntPtr.Zero)
            {
                DeleteProcThreadAttributeList(attributes);
                Marshal.FreeHGlobal(attributes);
            }
            foreach (IntPtr pointer in allocations) Marshal.FreeHGlobal(pointer);
            if (process.hThread != IntPtr.Zero) CloseHandle(process.hThread);
            if (process.hProcess != IntPtr.Zero) CloseHandle(process.hProcess);
            CloseHandle(job);
            FreeSid(sid);
        }
    }

    // Winsock refuses to initialise in a low privilege container without read access to its
    // catalog in HKLM. "registryRead" grants exactly that and no network capability.
    private static IntPtr AllocateCapability(List<IntPtr> allocations, string name)
    {
        IntPtr groups, sids;
        uint groupCount, sidCount;
        Check(DeriveCapabilitySidsFromName(name, out groups, out groupCount, out sids, out sidCount), "DeriveCapabilitySidsFromName");
        IntPtr entry = Allocate(allocations, IntPtr.Size * 2);
        Marshal.WriteIntPtr(entry, Marshal.ReadIntPtr(sids));
        Marshal.WriteIntPtr(entry, IntPtr.Size, new IntPtr(SE_GROUP_ENABLED));
        return entry;
    }

    private static IntPtr CreateLimitedJob(ulong memoryLimit)
    {
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        Check(job != IntPtr.Zero, "CreateJobObject");

        JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits = new JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_ACTIVE_PROCESS |
            JOB_OBJECT_LIMIT_PROCESS_MEMORY | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
        limits.BasicLimitInformation.ActiveProcessLimit = 1;
        limits.ProcessMemoryLimit = new UIntPtr(memoryLimit);
        int size = Marshal.SizeOf(typeof(JOBOBJECT_EXTENDED_LIMIT_INFORMATION));
        IntPtr pointer = Marshal.AllocHGlobal(size);
        try
        {
            Marshal.StructureToPtr(limits, pointer, false);
            Check(SetInformationJobObject(job, JobObjectExtendedLimitInformation, pointer, (uint)size), "SetInformationJobObject");
            // No desktop switching, clipboard, global atoms, display or system parameter changes.
            Marshal.WriteInt32(pointer, 0xFF);
            Check(SetInformationJobObject(job, JobObjectBasicUIRestrictions, pointer, 4), "SetInformationJobObject(UI)");
        }
        finally { Marshal.FreeHGlobal(pointer); }
        return job;
    }

    private static byte[] BuildEnvironment()
    {
        SortedDictionary<string, string> values = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (DictionaryEntry entry in Environment.GetEnvironmentVariables())
        {
            if (Array.IndexOf(AllowedEnvironment, (string)entry.Key) >= 0) values[(string)entry.Key] = (string)entry.Value;
        }
        StringBuilder block = new StringBuilder();
        foreach (KeyValuePair<string, string> pair in values) block.Append(pair.Key).Append('=').Append(pair.Value).Append('\0');
        block.Append('\0');
        return Encoding.Unicode.GetBytes(block.ToString());
    }

    private static string QuoteCommand(string[] command)
    {
        StringBuilder line = new StringBuilder();
        foreach (string argument in command)
        {
            if (line.Length > 0) line.Append(' ');
            line.Append('"');
            int slashes = 0;
            foreach (char c in argument)
            {
                if (c == '\\') { slashes++; continue; }
                if (c == '"') line.Append('\\', slashes * 2 + 1);
                else line.Append('\\', slashes);
                slashes = 0;
                line.Append(c);
            }
            line.Append('\\', slashes * 2).Append('"');
        }
        return line.ToString();
    }

    private static IntPtr Allocate(List<IntPtr> allocations, int size)
    {
        IntPtr pointer = Marshal.AllocHGlobal(size);
        allocations.Add(pointer);
        return pointer;
    }

    private static IntPtr Allocate(List<IntPtr> allocations, byte[] content)
    {
        IntPtr pointer = Allocate(allocations, content.Length);
        Marshal.Copy(content, 0, pointer, content.Length);
        return pointer;
    }

    private static void SetAttribute(IntPtr list, int attribute, IntPtr value, int size)
    {
        Check(UpdateProcThreadAttribute(list, 0, new IntPtr(attribute), value, new IntPtr(size), IntPtr.Zero, IntPtr.Zero),
            "UpdateProcThreadAttribute");
    }

    private static void Check(bool succeeded, string operation)
    {
        if (!succeeded) throw new Win32Exception(Marshal.GetLastWin32Error(), operation + " failed (" + Marshal.GetLastWin32Error() + ")");
    }

    // --------------------------------------------------------------------- AMSI
    // Request:  uint32 length, then the buffer.   Response: uint32 AMSI result, or 0xFFFFFFFF on failure.

    private static int AmsiLoop()
    {
        IntPtr context;
        int hr = AmsiInitialize("Venom", out context);
        if (hr != 0) Marshal.ThrowExceptionForHR(hr);
        try
        {
            using (Stream input = Console.OpenStandardInput())
            using (Stream output = Console.OpenStandardOutput())
            {
                output.Write(BitConverter.GetBytes(0u), 0, 4);
                output.Flush();
                byte[] header = new byte[4];
                while (ReadFully(input, header, 4))
                {
                    uint length = BitConverter.ToUInt32(header, 0);
                    if (length > 64 * 1024 * 1024) return ExitUsage;
                    byte[] content = new byte[length];
                    if (!ReadFully(input, content, content.Length)) break;
                    uint result;
                    hr = AmsiScanBuffer(context, content, length, "attachment", IntPtr.Zero, out result);
                    output.Write(BitConverter.GetBytes(hr == 0 ? result : 0xFFFFFFFFu), 0, 4);
                    output.Flush();
                }
            }
            return 0;
        }
        finally { AmsiUninitialize(context); }
    }

    private static bool ReadFully(Stream stream, byte[] buffer, int count)
    {
        int offset = 0;
        while (offset < count)
        {
            int read = stream.Read(buffer, offset, count - offset);
            if (read <= 0) return false;
            offset += read;
        }
        return true;
    }

    // ------------------------------------------------------------------ interop

    private const int HRESULT_ALREADY_EXISTS = unchecked((int)0x800700B7);
    private const int STD_INPUT_HANDLE = -10;
    private const int STD_OUTPUT_HANDLE = -11;
    private const int STD_ERROR_HANDLE = -12;
    private const uint HANDLE_FLAG_INHERIT = 1;
    private const int SE_GROUP_ENABLED = 4;
    private const uint INFINITE = 0xFFFFFFFF;
    private const int STARTF_USESTDHANDLES = 0x100;

    private const uint CREATE_SUSPENDED = 0x4;
    private const uint CREATE_UNICODE_ENVIRONMENT = 0x400;
    private const uint BELOW_NORMAL_PRIORITY_CLASS = 0x4000;
    private const uint NORMAL_PRIORITY_CLASS = 0x20;
    private const uint EXTENDED_STARTUPINFO_PRESENT = 0x80000;
    private const uint DETACHED_PROCESS = 0x8;

    private const int PROC_THREAD_ATTRIBUTE_HANDLE_LIST = 0x20002;
    private const int PROC_THREAD_ATTRIBUTE_MITIGATION_POLICY = 0x20007;
    private const int PROC_THREAD_ATTRIBUTE_SECURITY_CAPABILITIES = 0x20009;
    private const int PROC_THREAD_ATTRIBUTE_CHILD_PROCESS_POLICY = 0x2000E;
    private const int PROC_THREAD_ATTRIBUTE_ALL_APPLICATION_PACKAGES_POLICY = 0x2000F;
    private const int PROCESS_CREATION_CHILD_PROCESS_RESTRICTED = 1;
    private const int PROCESS_CREATION_ALL_APPLICATION_PACKAGES_OPT_OUT = 1;

    private const long MITIGATION_EXTENSION_POINT_DISABLE = 1L << 32;
    private const long MITIGATION_IMAGE_LOAD_NO_REMOTE = 1L << 52;
    private const long MITIGATION_IMAGE_LOAD_NO_LOW_LABEL = 1L << 56;

    private const int JobObjectBasicUIRestrictions = 4;
    private const int JobObjectExtendedLimitInformation = 9;
    private const uint JOB_OBJECT_LIMIT_ACTIVE_PROCESS = 0x8;
    private const uint JOB_OBJECT_LIMIT_PROCESS_MEMORY = 0x100;
    private const uint JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION = 0x400;
    private const uint JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;

    [StructLayout(LayoutKind.Sequential)]
    private struct SECURITY_CAPABILITIES { public IntPtr AppContainerSid; public IntPtr Capabilities; public uint CapabilityCount; public uint Reserved; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct STARTUPINFO
    {
        public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct STARTUPINFOEX { public STARTUPINFO StartupInfo; public IntPtr lpAttributeList; }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

    [StructLayout(LayoutKind.Sequential)]
    private struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit;
        public UIntPtr Affinity; public uint PriorityClass, SchedulingClass;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct IO_COUNTERS { public ulong a, b, c, d, e, f; }

    [StructLayout(LayoutKind.Sequential)]
    private struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION BasicLimitInformation; public IO_COUNTERS IoInfo;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    private static extern int CreateAppContainerProfile(string name, string displayName, string description, IntPtr capabilities, uint capabilityCount, out IntPtr sid);
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    private static extern int DeleteAppContainerProfile(string name);
    [DllImport("userenv.dll", CharSet = CharSet.Unicode)]
    private static extern int DeriveAppContainerSidFromAppContainerName(string name, out IntPtr sid);
    [DllImport("api-ms-win-security-base-l1-2-2.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool DeriveCapabilitySidsFromName(string name, out IntPtr groupSids, out uint groupCount, out IntPtr sids, out uint sidCount);
    [DllImport("advapi32.dll")]
    private static extern IntPtr FreeSid(IntPtr sid);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr GetStdHandle(int handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returnSize);
    [DllImport("kernel32.dll")]
    private static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "CreateProcessW")]
    private static extern bool CreateProcess(string application, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes,
        bool inheritHandles, uint flags, IntPtr environment, string currentDirectory, ref STARTUPINFOEX startupInfo, out PROCESS_INFORMATION process);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool TerminateProcess(IntPtr process, int exitCode);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetExitCodeProcess(IntPtr process, out uint exitCode);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);

    [DllImport("amsi.dll", CharSet = CharSet.Unicode)]
    private static extern int AmsiInitialize(string applicationName, out IntPtr context);
    [DllImport("amsi.dll")]
    private static extern void AmsiUninitialize(IntPtr context);
    [DllImport("amsi.dll", CharSet = CharSet.Unicode)]
    private static extern int AmsiScanBuffer(IntPtr context, byte[] buffer, uint length, string contentName, IntPtr session, out uint result);
}
