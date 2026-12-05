module.exports = {
  extends: './electron-builder.yml',
  artifactName: 'APX-' + process.env.APX_DESKTOP_VERSION + '-win-x64-unsigned-development.exe',
  nsis: {
    include: 'build/windows-installer.generated.nsh',
    installerSidebar: 'build/installerSidebar.bmp',
    uninstallerSidebar: 'build/installerSidebar.bmp',
    createDesktopShortcut: false,
    createStartMenuShortcut: false,
  },
}
