// Runs inside the pinned workspace's Local provider. Defaults are scoped to
// a fresh composer, not written to the user's global model preferences.
function composerDefaults(params, signal, cleanup, isAvailable) {
  const [selection, setSelection] = signal(window.__oseMagpie)
  const update = () => setSelection(window.__oseMagpie)
  window.addEventListener("ose-magpie-change", update)
  cleanup(() => window.removeEventListener("ose-magpie-change", update))
  const [manual, setManual] = signal(false)
  const [ownEffort, setOwnEffort] = signal(false)
  let route
  return {
    choose() { setManual(true) },
    adjust() { setOwnEffort(true) },
    current() {
      const id = params.id
      if (id !== route) {
        route = id
        setManual(false)
        setOwnEffort(false)
      }
      if (id !== "new" || manual()) return
      const current = selection()
      if (!current?.connected || !current.defaultModel) return
      const model = {providerID: "ose-magpie", modelID: current.defaultModel}
      if (isAvailable(model)) return model
    },
    effort(model) {
      const current = selection()
      if (params.id !== "new" || manual() || ownEffort() || !current?.connected ||
          model.provider.id !== "ose-magpie" || current.defaultModel !== model.id) return
      if (Object.hasOwn(model.variants ?? {}, current.effort)) return current.effort
    },
  }
}

export function rewriteMagpieDefaults(source) {
  const edits = [
    ['name:"Local",init:()=>{const e=No(),t=Pg(),n=v2(),r=bP();',
      'const oseDefaults=(' + composerDefaults.toString() + ')(Mo(),ce,me,o);'],
    ['h=W(()=>{const p=s.current();if(!p)return;', 'const oseModel=oseDefaults.current();if(oseModel&&p.name==="research")return oseModel;'],
    ['set(p,b){Et(()=>{const w=s.current(),_=p,I=_??f();', 'if(p)oseDefaults.choose();'],
    ['variant:{current(){const p=g();return p?T2(', 'oseDefaults.effort(p)??'],
    ['set(p){const b=g();if(!b)return;const w=Object.keys(b.variants??{});', 'oseDefaults.adjust();'],
  ]
  for (const [anchor, addition] of edits) {
    if (source.split(anchor).length !== 2) throw new Error("Unsupported workspace default-model anchor")
    source = source.replace(anchor, () => anchor + addition)
  }
  return source
}
