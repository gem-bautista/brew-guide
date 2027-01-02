import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { App } from './App'
import { keepUpToDate } from './appUpdate'
import { loadEditedRecipes, loadPersonalRecipes } from './storage/library'
import { carryOverPhotos, withPhotos } from './storage/photos'

keepUpToDate()

// The photos are read before the first paint, so no card changes once it shows.
void Promise.all([withPhotos(loadPersonalRecipes()), withPhotos(loadEditedRecipes())]).then(([personal, edited]) => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App saved={{ personal, edited }} />
    </StrictMode>,
  )
  return carryOverPhotos()
})
