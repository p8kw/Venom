<div align="center">

<img src="./assets/readme/hero.svg" width="100%" alt="Venom, the Discord bot that stops scam pictures">

# **Venom Bot**

### **A Discord bot that deletes scam pictures and bans the accounts that post them**

**It finds the fake "MrBeast" giveaways, crypto casinos and invented withdrawals inside the picture itself, deletes them and stops the account behind them.**

<img src="./assets/readme/line.svg" width="100%" alt="">

## **Why Your Server Needs It**

**The scam hides in pictures.** Word filters and link blockers read messages. These campaigns post screenshots with almost no text around them.

**It comes from people you trust.** Stolen accounts post in every channel they can reach, so members believe it.

**It costs real money.** A promo code, a "bonus" and a deposit that never comes back.

**It never sleeps.** Moderators do. Venom watches every channel it can see, at any hour.

<img src="./assets/readme/line.svg" width="100%" alt="">

## **What the Bot Does**

<img src="./assets/readme/text.svg" width="190" alt="Reads English and Arabic text">
<img src="./assets/readme/look.svg" width="190" alt="Sees with a local vision AI">
<img src="./assets/readme/crop.svg" width="190" alt="Recognises cropped pictures">
<img src="./assets/readme/qr.svg" width="190" alt="Reads QR codes and never opens them">

<img src="./assets/readme/delete.svg" width="190" alt="Deletes the whole message">
<img src="./assets/readme/ban.svg" width="190" alt="Ban, kick or timeout">
<img src="./assets/readme/review.svg" width="190" alt="Asks you when it is unsure">
<img src="./assets/readme/local.svg" width="190" alt="Private, nothing is uploaded">

<img src="./assets/readme/line.svg" width="100%" alt="">

## **How the Bot Works**

<img src="./assets/readme/flow.svg" width="100%" alt="Posted, opened in a sandbox, read by AI, two proofs, deleted and banned">

**It understands, it does not only compare.** The text, the look, the layout and QR codes are weighed together, so a new version of an old scam is still a scam.

**Several pictures, one story.** A campaign split over many pictures of one member is put back together.

**Doubt never bans.** A member is punished only when confidence is high **and** two independent proofs agree. Everything else goes to a private review channel with two buttons.

<img src="./assets/readme/line.svg" width="100%" alt="">

## **Measured, Not Promised**

<img src="./assets/readme/results.svg" width="100%" alt="37 of 39 prohibited pictures stopped, 0 of 58 ordinary pictures punished">

**97 real pictures from the web that the training never saw**, tested once with the default settings.

**Cropped scam pictures are harder:** of 119 cut pieces, **87 were punished** and **9 went to review**.

**No detector is perfect.** A small test is no guarantee, so read the review channel.

<img src="./assets/readme/line.svg" width="100%" alt="">

## **Security of the Bot**

**No external AI.** Every picture is analysed on your own computer and never stored.

**No trust in files.** Pictures are opened in an operating system sandbox without network, files or secrets.

**No clicked links.** Addresses in messages and QR codes are never opened.

**No silent failure.** If the sandbox is missing, Venom refuses to open pictures and says so.

<img src="./assets/readme/line.svg" width="100%" alt="">

## **Get Started**

**You need** Node.js 22.13 or newer 22.x, about 1 GB of memory and 450 MB of disk

**1.** Create an application in the [**Discord Developer Portal**](https://discord.com/developers/applications) and switch on **Message Content Intent**

**2.** Download this project and run `npm install`, then `npm run setup`

**3.** Open `.env` and fill in `DISCORD_TOKEN`, `CLIENT_ID` and `MAIN_OWNER_ID`

**4.** Invite the bot, then move its role **above** the roles of your members

**5.** Run `npm start` and write `!help` in your server

**Never share your token.** `.env` stays on your computer and is excluded from uploads.

</div>

<img src="./assets/readme/line.svg" width="100%" alt="">

<details>
<summary><b>Before you use the defaults</b></summary>

The defaults are **strict**, **ban** and **limit 1**. One ordinary trading chart or one MrBeast thumbnail can lead to a ban. If your members share such pictures, choose **scam only**, a higher limit or **delete only** first, and read the review logs for a few days.

- **Strict** also removes MrBeast content, trading pictures, crypto and investment advertising and payment screenshots. Each can be switched off.
- **Scam only** removes only pictures with evidence of fraud.
- Owners and administrators are **not** exempt. Add exceptions in the panel.
- Webhooks and other bots: the message is deleted, the account is never punished.
- Faces are not recognised. Stickers, avatars and videos are not examined.
- Messages written while the bot was offline are not examined afterwards.

</details>

<details>
<summary><b>Invitation and permissions</b></summary>

Replace `CLIENT_ID` in this address:

`https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot&permissions=1374659095574`

- **View Channels, Read Message History, Connect**: receiving pictures, also in voice channel chats
- **Send Messages, Send Messages in Threads**: the panel and the logs
- **Manage Messages**: deleting prohibited messages
- **Ban, Kick and Timeout Members**: the punishment you choose
- **Manage Channels, Manage Roles**: creating the private log channels

Administrator is not necessary. Venom lists channels it cannot protect in `security-logs`.

</details>

<details>
<summary><b>Windows and Linux</b></summary>

- **Windows 10 or 11**: nothing else to install. The sandbox is an AppContainer, built with the compiler that ships with Windows. The program files it needs are copied to `C:\ProgramData\Venom`.
- **Linux**: install `bubblewrap`. The Linux sandbox is written but has **not been tested on a real system yet**.
- A graphics card is not necessary.
- `npm run setup -- --remove` removes everything outside the project folder.
- Keep the project folder out of OneDrive, Dropbox and similar programs. They would copy `.env` and the database.

</details>

<details>
<summary><b>Commands</b></summary>

- `npm start` starts the bot
- `npm run setup` downloads the models, compares their checksums, builds and tests the sandbox
- `npm test` runs all tests against a stand-in for Discord, nobody is punished
- `npm run simulate` measures the detection on generated pictures, `-- --images folder` adds your own
- `npm run benchmark` measures the speed on your computer
- `npm run security-check` tests sandbox, checksums, packages and secrets

</details>

<details>
<summary><b>Security in detail</b></summary>

1. **Source**: only https addresses of Discord's own servers, no redirects, no private addresses.
2. **Limits**: 25 MB, 40 megapixels, 12,000 pixels per side, 1,000 frames.
3. **Structure**: the content decides, not the file name. A second file behind the picture is cut off and reported.
4. **Antivirus**: the bytes are shown in memory to the antivirus that is already installed. A clean answer is not treated as proof.
5. **Sandbox**: each process has to fail at reading a secret, writing, starting a program and opening a connection before it receives a picture.

Stored in `data/database.sqlite`: settings, owners, log channel IDs, violations and detections (deleted after 30 days), approved references and icon IDs. Text read from pictures is never stored or logged. Nothing is learned automatically.

</details>

<details>
<summary><b>Models</b></summary>

- **Picture**: SigLIP 2 base patch32 256, `onnx-community`, made by Google, Apache-2.0
- **Finding text, English and Arabic**: PP-OCRv5 mobile, `PaddlePaddle`, Apache-2.0

All are ONNX files, a format without executable code. Addresses, versions and checksums are in `config/models.js`.

</details>

<details>
<summary><b>Project structure</b></summary>

- `index.js` starts and stops the bot
- `config/` limits, defaults, reason codes, pinned models, learned numbers
- `src/core/` start order, Discord client, `.env` check
- `src/commands/`, `src/events/` `!help` and Discord events
- `src/components/` panels, modals, log messages and the handlers behind every button
- `src/services/` protection flow, queue, punishments, logs, owners, references
- `src/security/` download, structure check, antivirus, checksums, sandbox
- `src/workers/` the isolated processes and their supervision
- `src/engine/` fingerprints, text, vision model, layout, QR, correlation, decision
- `src/database/` SQLite connection, migrations and queries
- `native/windows/` source of the Windows sandbox host
- `scripts/` setup, cleanup after installation, benchmark, security check
- `tests/` unit, integration and security tests, simulation

</details>

<details>
<summary><b>Problems</b></summary>

- **Check the .env file**: the message names the setting
- **Images cannot be decoded safely**: run `npm run setup`, it names the reason
- **Model file is missing or changed**: run `npm run setup`
- **No answer to `!help`**: only owners get the panel, check `MAIN_OWNER_ID`
- **Punishment Failed, Higher Role**: move the role of the bot up
- **Unprotected Channels**: give the bot its permissions in these channels
- **Slow**: another program uses the processor, and Venom gives way on purpose

</details>

<div align="center">

<img src="./assets/readme/line.svg" width="100%" alt="">

**Venom is not affiliated with Discord or MrBeast.**

</div>
