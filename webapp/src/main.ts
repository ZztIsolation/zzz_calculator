import { createPinia } from "pinia"
import { createApp } from "vue"
import App from "@/App.vue"
import { router } from "@/router"
import { useAccountStore } from "@/stores/account"
import { useAppConfigStore } from "@/stores/app-config"
import { recoverStartupData } from "@runtime/startup-recovery"
import { formatStartupError } from "@runtime/startup-errors"
import "@/styles/tokens.css"
import { initTheme } from "@/runtime/theme"
import "@/styles/workbench.css"

initTheme()

async function bootstrap() {
  const pinia = createPinia()
  const accountStore = useAccountStore(pinia)
  let startupError = ""
  try {
    await recoverStartupData()
  } catch (error) {
    startupError = formatStartupError(error)
  }
  if (!startupError) {
    try {
      await accountStore.ensureLoaded()
    } catch {
      // Account-dependent views expose the shared error state and retry action.
    }
  }
  try {
    await useAppConfigStore(pinia).load()
  } catch {
    // The store starts with all optional feature flags disabled.
  }

  createApp(App, { startupError })
    .use(pinia)
    .use(router)
    .mount("#app")
}

void bootstrap()
