<!-- markdownlint-disable MD001 MD013 MD026 MD033 MD036 MD041 -->

<div align="center">

<img src="public/icons/arch-192.png" alt="Arch Linux logo" width="128" />

# Arch Linux

### Full Arch Linux terminal—right in your browser.

Open the site, click **Boot**, and start working in a full-screen Arch Linux environment as `root`. No installs, no virtual machine setup, and no remote server required—everything lives in your browser and keeps working offline after the first visit.

[![Live Site](https://img.shields.io/badge/Live%20Site-arch.jeremytw.qzz.io-1793D1?logo=archlinux&logoColor=white)](https://arch.jeremytw.qzz.io)
[![Powered by unkernel](https://img.shields.io/badge/Powered%20by-unkernel-555555)](https://github.com/pithings/unkernel)
[![Languages](https://img.shields.io/badge/Languages-20-2EA44F)](#controls)
[![Offline Ready](https://img.shields.io/badge/Offline-Ready-007ACC)](#getting-started)
[![License: GPL-2.0-or-later](https://img.shields.io/badge/License-GPL--2.0--or--later-blue.svg)](LICENSE)

**Zero setup · Offline ready · Persistent local disks · Touch friendly · 20 languages**

<p align="center">
  <b>Translations:</b>
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io#readme">English</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/zh-Hant.md">繁體中文</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/zh-Hans.md">简体中文</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/ja.md">日本語</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/ko.md">한국어</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/de.md">Deutsch</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/fr.md">Français</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/es.md">Español</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/pt-br.md">Português (Brasil)</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/ru.md">Русский</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/it.md">Italiano</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/nl.md">Nederlands</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/pl.md">Polski</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/tr.md">Türkçe</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/vi.md">Tiếng Việt</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/id.md">Bahasa Indonesia</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/hu.md">Magyar</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/cs.md">Čeština</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/hi.md">हिन्दी</a> |
  <a href="https://github.com/JeremySu0818/arch.jeremysu0818.github.io/blob/main/docs/readme/ar.md">العربية</a>
</p>

</div>

---

## Highlights

<table>
<tr>
<td width="50%" valign="top">

<h3>One-click startup</h3>

Click **Boot** and a local disk named **Arch Linux** is created automatically on your first visit—straight into a `root` shell.

</td>
<td width="50%" valign="top">

<h3>Offline ready</h3>

Once downloaded, the system files stay cached in your browser so you can reboot anytime, even without an internet connection.

</td>
</tr>
<tr>
<td width="50%" valign="top">

<h3>Local disk management</h3>

Create multiple disks, resize them as needed, export `.raw` backups, or import saved disks back into your browser.

</td>
<td width="50%" valign="top">

<h3>Built for desktop &amp; mobile</h3>

Full keyboard shortcuts, right-click menu, search, and zoom on desktop—plus a swipeable special-key bar on touch screens.

</td>
</tr>
</table>

---

## Getting Started

1. Open [arch.jeremytw.qzz.io](https://arch.jeremytw.qzz.io) in a modern browser.
2. Click **Boot**. On your first visit, a local disk named **Arch Linux** is created automatically and the system files are downloaded once.
3. You are logged in as `root` in a full-screen terminal.
4. When you are done, type `exit` in the terminal or click **Power Off** to save your changes and shut down cleanly.

> [!TIP]
> After the first download, the site works offline and can also be installed as a standalone app from **Settings → Install App** (when supported by your browser).

---

## Controls

The top bar provides the main session controls:

- **Boot** — Start the selected disk (`Ctrl+Shift+B`).
- **Power Off** — Gracefully stop the running session.
- **Settings** — Open runtime and disk settings (`Ctrl+Shift+S`).
- **Fullscreen** — Toggle fullscreen mode.
- **Language** — Switch the interface language (20 languages supported).

---

## Settings

Stop the session before changing settings or managing disks.

### Runtime Environment

- **Local Disk** — Choose which saved disk to boot.
- **CPU Cores** — Select `Auto (2–4 cores)`, `1`, `2`, or `4` cores.
- **Memory** — Choose between `512 MiB` and `4096 MiB` (default `1024 MiB`).
- **Wisp Proxy** — Leave blank to use the default network relay, or enter your own `wss://` proxy URL.

### Disk Management

- **Create Disk** — Create a new local disk with a custom name.
- **Import Disk** — Restore a previously saved `.raw`, `.img`, or `.gz` disk image.
- **Export Disk** — Download a backup of the selected disk.
- **Resize Disk** — Expand the size of the selected disk.
- **Delete Disk** — Permanently remove the selected disk.
- **Request Persistent Storage** — Ask the browser to avoid automatically clearing your saved disks.
- **Install App** — Shown when your browser supports installing the site as a standalone app.

---

## Terminal Shortcuts & Mouse Actions

| Action | Shortcut |
| --- | --- |
| Boot | `Ctrl+Shift+B` |
| Open / Close Settings | `Ctrl+Shift+S` |
| Copy | `Ctrl+Shift+C` or `Ctrl+Insert` |
| Paste | `Ctrl+Shift+V` or `Shift+Insert` |
| Select All | `Ctrl+Shift+A` |
| Search Output | `Ctrl+Shift+F` |
| Font Size Up / Down / Reset | `Ctrl+Shift++` / `Ctrl+Shift+-` / `Ctrl+Shift+0` |
| Scroll to Top / Bottom | `Shift+Home` / `Shift+End` |

- **Right-click** to open the terminal menu (Copy, Paste, Select All, Search, Clear Screen). Hold `Shift` while right-clicking if an app inside the terminal captures the mouse.
- **Middle-click** to paste.
- **`Ctrl`/`Cmd` + click** a URL to open it in a new tab.

---

## Mobile & Touch Controls

On touch screens, an extra key bar appears below the terminal:

- Tap **CTRL** or **ALT** to apply it to the next key; **long-press** to lock it on.
- **Long-press** arrow or paging keys to repeat them.
- **Swipe up** on keys with a corner hint: `ESC` (`~`), `/` (`\`), `-` (`|`), `PGUP` (**Paste**), and `PGDN` (toggle keyboard).
- **Swipe left or right** on the key bar to switch to the text input bar for typing or pasting text. Tap **KEYS** (or press `Esc`) to return.

---

## Good to Know

- To update installed Arch packages, run `pacman -Syu` inside the terminal.
- An exported disk should be paired with the same base system version when imported back.

> [!IMPORTANT]
> All disks are stored locally in your browser. **Clearing site data will delete them**—use **Export Disk** in **Settings** to keep regular backups.

---

## Building Locally

Requires Linux x86-64, Node.js 24, and a local build toolchain (see `scripts/build-engine.sh`).

```sh
npm ci
scripts/build-engine.sh
npm run quality
npm run dev
```

---

## License

Licensed under **GPL-2.0-or-later**. Upstream components remain under their respective licenses.
