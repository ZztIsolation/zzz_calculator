/// <reference types="vite/client" />

declare const __ZZZ_SCANNER_LAUNCHER_MIN_VERSION__: string
declare const __ZZZ_SCANNER_VERSION__: string

declare module "*.vue" {
  import type { DefineComponent } from "vue"
  const component: DefineComponent<object, object, unknown>
  export default component
}
