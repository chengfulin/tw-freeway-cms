import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import './styles/tokens.css'
import './styles/base.css'

// Setup 骨架：路由、替身注入（__FIXTURE_ENABLED__）於 Foundational 任務補上。
createApp(App).use(createPinia()).mount('#app')
