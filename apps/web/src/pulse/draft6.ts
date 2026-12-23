// Scoped to the account's reload callback. No notes or prices enter browser storage.
const stores=new WeakMap<object,Map<string,any>>()
export function draftMap(account:object){
 let records=stores.get(account)
 if(!records){records=new Map();stores.set(account,records)}
 return records
}
export function validSymbol(s:unknown):s is string{
 return typeof s==='string'&&/^[A-Z0-9.-]{1,12}$/.test(s)
}
export function draftFilled(d:{entry:string;stop:string;target:string;note:string;edited?:boolean}){
 return Boolean(d.entry||d.stop||d.target||d.note?.trim()||d.edited)
}
