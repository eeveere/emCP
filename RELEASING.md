# Releasing emCP

Consumers (the global `semantic-code-mcp` command and projects that import emCP's `dist/`) run an
**installed copy** made from a tagged tarball, never the development checkout. Changing branches,
merging or rebuilding in the checkout does not affect them until you install a new tarball.

Tarballs are kept in `C:\Users\Capta\dev.work\releases\emCP\`. Each step below is a separate
command; run the next one only after the previous one has finished.

## 1. Prepare the release commit

1. On `main`, with a clean working tree, set the new version in `package.json`,
   `package-lock.json` (the two `version` fields at the top) and `src/core/version.ts`.
2. Change any "Unreleased" notes in `docs/compatibility.md` to the new version.
3. Rebuild and check, then commit everything including `dist/`:

```powershell
npm run build
```

```powershell
npm run check
```

```powershell
git commit -am "chore(release): X.Y.Z"
```

## 2. Tag

Annotated tag on that commit (local only; push it separately if you want it on GitHub):

```powershell
git tag -a vX.Y.Z -m "semantic-code-mcp X.Y.Z: <one-line summary>"
```

## 3. Pack from a clean copy of the tag

Pack from `git archive` output, not from the working tree, so only committed files are included:

```powershell
$tmp = Join-Path $env:TEMP 'emcp-release-vX.Y.Z'
```

```powershell
New-Item -ItemType Directory $tmp | Out-Null; git archive --format=tar -o "$tmp.tar" vX.Y.Z; tar -xf "$tmp.tar" -C $tmp; Remove-Item "$tmp.tar"
```

```powershell
npm pack $tmp --pack-destination C:\Users\Capta\dev.work\releases\emCP
```

Check the result: the first command should list `package/dist/index.js` and nothing under `src/`
or `tests/`; the second should print the new version.

```powershell
tar -tzf C:\Users\Capta\dev.work\releases\emCP\semantic-code-mcp-X.Y.Z.tgz | Select-String 'dist/index.js|^package/(src|tests)/'
```

```powershell
tar -xOzf C:\Users\Capta\dev.work\releases\emCP\semantic-code-mcp-X.Y.Z.tgz package/dist/core/version.js
```

Then delete the temporary folder:

```powershell
Remove-Item -Recurse -Force $tmp
```

## 4. Install (upgrade consumers)

Stop anything that is running emCP first (MCP clients, Capsule scripts); they keep the old code in
memory until restarted.

```powershell
npm install -g C:\Users\Capta\dev.work\releases\emCP\semantic-code-mcp-X.Y.Z.tgz
```

Check:

```powershell
npm ls -g semantic-code-mcp
```

The installed copy lives at `C:\Users\Capta\AppData\Roaming\npm\node_modules\semantic-code-mcp`.
Projects that import emCP directly point at its `dist/index.js`, so they get the new version as
soon as it is installed. An install replaces that folder, so a project that must stay on an older
version needs its own copy instead.

## Roll back

Reinstall the previous tarball; it replaces the installed copy:

```powershell
npm install -g C:\Users\Capta\dev.work\releases\emCP\semantic-code-mcp-<previous>.tgz
```

Keep old tarballs in the releases folder for this reason. If a tarball was deleted, rebuild it
from its tag with step 3.

## Back to running the development checkout (not recommended)

`npm link` in the checkout replaces the installed copy with a junction to the checkout, which is
how consumers ran before releases. Undo it with `npm uninstall -g semantic-code-mcp`, then install
a tarball again.

## Releases

| Version | Tag      | Commit    | Tarball SHA256                                                     |
| ------- | -------- | --------- | ------------------------------------------------------------------ |
| 0.8.0   | `v0.8.0` | `4d42a07` | `cf28c475dcf3535182220df33692cbf79f06d6d5adeccee971e9d248a7a92185` |
