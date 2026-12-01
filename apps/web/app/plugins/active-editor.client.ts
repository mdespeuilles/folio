// Never in useState: an editor cannot be serialized.
export default defineNuxtPlugin(() => ({ provide: { activeEditor: shallowRef(null) } }))
