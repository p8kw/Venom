// Errors carrying a stable code. Messages of ScanError are shown in security-logs, so they never
// contain attachment content.

export class ScanError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'ScanError';
    this.code = code;
  }
}

export class SetupError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'SetupError';
  }
}
