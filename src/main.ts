import { createApp } from "vue";
import "./styles/style.css";
import "flyonui/flyonui";
import App from "./App.vue";
import pinia from "./stores";
import { useThemeStore } from "./stores/theme";
import router from "./routes";

const app = createApp(App);
app.use(pinia);
// 挂载前恢复主题，避免首屏先渲染默认配色再跳变
useThemeStore(pinia).initTheme();
app.use(router);
app.mount("#app");
