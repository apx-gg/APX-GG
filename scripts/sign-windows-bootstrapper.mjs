import signWindowsArtifact from './sign-windows-artifact.mjs'

const target = process.argv[2]
if (!target) throw new Error('Pass the built native APX bootstrapper path.')
await signWindowsArtifact({ path: target, hash: 'sha256' })
