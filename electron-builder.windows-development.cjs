module.exports = {
  extends: './electron-builder.yml',
  artifactName: process.env.APX_ENGINE_ARTIFACT_NAME || 'APX-' + process.env.APX_DESKTOP_VERSION + '-win-x64-unsigned-development-engine.exe',
  directories: {
    output: process.env.APX_WINDOWS_OUTPUT_DIR || 'release',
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
