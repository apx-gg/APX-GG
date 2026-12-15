import {receipt} from './receipt.ts'
import type {Evidence} from './evidence.ts'
export function Receipt({result}:{result:Evidence}){
  const n=result.pairs.length
  if(!n)return <p>Insufficient comparable evidence.</p>
  return <details className="rounded border border-line p-3">
    <summary>Performance receipt · {result.status} · {n} paired {n===1?'trial':'trials'}</summary>
    <p>{n<3?'Low confidence · insufficient replication':'Repeated measurements · manual scene matching'} · Mean paired FPS change {result.gain.toFixed(2)}%</p>
    <div className="overflow-auto"><table className="w-full text-left tabular-nums">
      <thead><tr>{['Mean per run','Baseline','Optimized','Change'].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{receipt(result).map(r=><tr key={r.label}><td>{r.label}</td>{[r.base,r.test,r.difference].map((v,i)=><td key={i}>{v?.toFixed(2)??'—'}</td>)}</tr>)}</tbody>
    </table></div>
    {result.pairs.map(({base,test,gain})=><p key={test.id}>{new Date(base.at).toLocaleString()} ↔ {new Date(test.at).toLocaleString()} · {test.plan?.name} · {gain.toFixed(2)}% FPS · restoration {test.restoration}</p>)}
    <small>Application presents only. Lower frame times are preferable. Missing data stays blank. Electron excludes external collectors. Background workloads, focus and manual settings may differ. These comparisons do not establish causation.</small>
  </details>
}
