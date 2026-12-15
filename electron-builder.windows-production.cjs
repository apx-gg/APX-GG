module.exports = {
  extends: './electron-builder.yml',
  artifactName: process.env.APX_ENGINE_ARTIFACT_NAME || 'APX-' + process.env.APX_DESKTOP_VERSION + '-win-x64-engine.exe',
  directories: {
    output: process.env.APX_WINDOWS_OUTPUT_DIR || 'release',
  },
  win: {
    publish: [{ provider: 'github', owner: 'apx-gg', repo: 'APX-GG', releaseType: 'release' }],
    forceCodeSigning: true,
    verifyUpdateCodeSignature: true,
    signtoolOptions: {
      sign: './scripts/sign-windows-artifact.mjs',
      publisherName: process.env.APX_EXPECTED_PUBLISHER,
      signingHashAlgorithms: ['sha256'],
      rfc3161TimeStampServer: 'http://timestamp.acs.microsoft.com',
    },
  },
  nsis: {
    include: 'build/windows-installer.generated.nsh',
    installerSidebar: 'build/installerSidebar.bmp',
    installerHeader: 'build/installerHeader.bmp',
    uninstallerSidebar: 'build/installerSidebar.bmp',
    createDesktopShortcut: false,
    createStartMenuShortcut: false,
  },
}
