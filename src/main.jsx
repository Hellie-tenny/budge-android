import '@fontsource/poppins/400.css'
import '@fontsource/poppins/600.css'
import '@fontsource/poppins/700.css'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { applyTheme, watchSystemTheme } from './theme.js'
applyTheme() // before the first draw, so the app never flashes the wrong colours
watchSystemTheme()
createRoot(document.getElementById('root')).render(<App />)
