# OwnPhone

Small Electron desktop wrapper for the Jobcakes phone page.

## Run

```powershell
npm install
npm start
```

## Check

```powershell
npm run check
```

## Build

```powershell
npm run build
```

The Windows installer and unpacked app are written to `dist`. The app icon uses
`src/assets/jobcakes.ico`.

## Current behavior

- Opens `https://app.jobcakes.com/phone` in a persistent Electron session.
- Shows the phone page under a small desktop header with reload and browser-open controls.
- Keeps credentials out of source; sign in through the embedded Jobcakes page.
