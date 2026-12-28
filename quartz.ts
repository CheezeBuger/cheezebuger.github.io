import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"
import { InteractiveBlock } from "./interactive-block"

const config = await loadQuartzConfig()
config.plugins.transformers.unshift(InteractiveBlock())
export default config
export const layout = await loadQuartzLayout()
