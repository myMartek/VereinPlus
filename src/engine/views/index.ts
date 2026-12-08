/** Alle Ansichten der App nach Namen; der Name ist "datei.ansicht", etwa "members.list" */
import type { View } from './context'
import { views as app } from './app'
import { views as backup } from './backup'
import { views as calendar } from './calendar'
import { views as dashboard } from './dashboard'
import { views as dwz } from './dwz'
import { views as eventimport } from './eventimport'
import { views as forme } from './forme'
import { views as gamesViews } from './games'
import { views as honors } from './honors'
import { views as importer } from './importer'
import { views as lists } from './lists'
import { views as members } from './members'
import { views as nextgame } from './nextgame'
import { views as player } from './player'
import { views as schedule } from './schedule'
import { views as search } from './search'
import { views as settings } from './settings'
import { views as statistics } from './statistics'
import { views as teams } from './teams'

const groups: Record<string, Record<string, View>> = {
  app,
  backup,
  calendar,
  dashboard,
  dwz,
  eventimport,
  forme,
  games: gamesViews,
  honors,
  importer,
  lists,
  members,
  nextgame,
  player,
  schedule,
  search,
  settings,
  statistics,
  teams
}

export const VIEWS: Record<string, View> = Object.fromEntries(
  Object.entries(groups).flatMap(([group, vs]) => Object.entries(vs).map(([name, v]) => [`${group}.${name}`, v]))
)
