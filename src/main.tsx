import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/commissioner/400.css'
import '@fontsource/commissioner/500.css'
import '@fontsource/commissioner/600.css'
import '@fontsource/commissioner/700.css'
import './styles.css'
import { App } from './App'
import { hydrate, update } from './store'
import { ensureFees, purgeTasks } from './lib'
import { startRates } from './rates'
import { startReminders } from './reminders'
import { startSheetSwipe, startSwipe } from './swipe'

hydrate().then(() => {
  update((d) => { ensureFees(d); purgeTasks(d) })
  startRates()
  startReminders()
  startSwipe()
  startSheetSwipe()
  // a new month adds the next fixed fee
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') update((d) => { ensureFees(d); purgeTasks(d) }) })
})
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
