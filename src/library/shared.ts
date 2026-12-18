import {games} from '../data/library.ts'
import {desktopBridge} from '../platform/desktop.ts'
import {identify,registry} from './registry.ts'
export const catalog=registry(games)
export async function quickScan(){
 const result=await desktopBridge.studio.getRigInstalledGames()
 return {...result,games:result.games.map(g=>({...g,canonicalId:identify(catalog,g.name,g.launchers)}))}
}
