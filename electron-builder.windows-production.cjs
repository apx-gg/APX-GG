module.exports = {
  extends: './electron-builder.yml',
  win: {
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
    uninstallerSidebar: 'build/installerSidebar.bmp',
    createDesktopShortcut: false,
    createStartMenuShortcut: false,
  },
}
