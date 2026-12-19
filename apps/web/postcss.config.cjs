// Keep the original declarations as dark fallbacks. Only adapt legacy palettes.
module.exports={plugins:[{postcssPlugin:'ttt-light',Once(root){
 if(!/\/(styles|workspace|workspace-accessibility|living-interface|board-fidelity|redesign|redesign-shell)\.css$/.test(root.source?.input.file||''))return
 const vars={}
root.walkDecls(d=>{
if(d.parent.selector?.includes('data-appearance')||d.prop.startsWith('--tt-')||d.prop.includes('mask')||!(/color|background|shadow|border|fill|stroke|^--/.test(d.prop)))return
let bg=/background|shadow|border/.test(d.prop)
d.value=d.value.replace(/#[\da-f]{3,8}\b|\bwhite\b/ig,c=>{
let s=c==='white'?'ffffff':c.slice(1);if(s.length<=4)s=[...s].map(x=>x+x).join('')
let [r,g,b]=s.match(/../g).map(h=>parseInt(h,16)),alpha=s.slice(6),light=(r+g+b)/3,res
if(bg){if(light<109)res=light<24?'f4f5ff':'ffffff';else if(light>180&&alpha)res='8675c8'}
else if(light>113){res=g>r+45&&g>b?'006c50':r>g+50?'a42346':b>r+48?'6024b1':light>217?'191538':'504971'}
if(!res)return c
let name='--ttc'+s;vars[name]='#'+res+alpha
return 'var('+name+','+c+')'
})
})
if(Object.keys(vars).length)root.append({source:root.source,selector:'html[data-appearance=glass]',nodes:Object.entries(vars).map(([prop,value])=>({source:root.source,prop,value}))})
}}]}
