const aliases = "e as B,s as p"
const allChoices =
  "Xe=S(()=>Mn({models:n.model.list(),current:P()?{providerID:P().provider.id,modelID:P().id}:void 0,recent:Wt().map(r=>({providerID:r.provider.id,modelID:r.id}))}))"
const modelTemplate =
  '<div class=model-settings-primary><div data-model-menu-scope class="flex flex-col"><div class=model-settings-models role=radiogroup aria-label=Model aria-orientation=vertical></div>'
const quick =
  'Ze=S(()=>{const r=n.model.pinned().filter($=>!!$).flatMap($=>xe($)?.model??[]),a=P()?xe(P())?.model:void 0;return he()!=="All"?Ce():oo({roster:qe(),pinned:r,current:a,available:Ce().map($=>$.model)}).flatMap($=>xe($)??[])}),'
const quickRows =
  'Zt=S(()=>no(Ze(),{roster:qe(),pinned:Jt(),hidden:Yt(),placeholders:he()==="All"})),'
const modelMount = "$.$$keydown=St,u($,l(ge,{get each(){return Zt()},"

function uniqueIndex(source, anchor, label) {
  const index = source.indexOf(anchor)
  if (index < 0 || source.indexOf(anchor, index + anchor.length) >= 0) {
    throw new Error(`Unexpected model picker bundle: ${label} anchor is not unique`)
  }
  return index
}

export function rewriteModelPicker(source) {
  if (typeof source !== "string") throw new TypeError("Model picker source must be a string")
  for (const [anchor, label] of [
    [aliases, "reactive attribute helper"],
    [allChoices, "all choices"],
    [modelTemplate, "model template"],
    [quick, "quick choices"],
    [quickRows, "quick rows"],
    [modelMount, "model mount"],
  ]) {
    uniqueIndex(source, anchor, label)
  }

  const nextQuick =
    "Ze=S(()=>{const r=n.model.pinned().filter($=>!!$).flatMap($=>xe($)?.key??[]);return he()!==\"All\"?Ce():no(Ce(),{roster:qe(),pinned:r,placeholders:!1}).map($=>$.choice)}),"
  const nextQuickRows =
    "Zt=S(()=>no(Ze(),{roster:qe(),pinned:Jt(),hidden:Yt(),placeholders:!1})),"
  const nextMount =
    '$.$$keydown=St,B(()=>p($,"data-ose-connected",Xe().length?"yes":"no")),u($,l(ge,{get each(){return Zt()},'

  return source
    .replace(quick, () => nextQuick)
    .replace(quickRows, () => nextQuickRows)
    .replace(modelMount, () => nextMount)
}
