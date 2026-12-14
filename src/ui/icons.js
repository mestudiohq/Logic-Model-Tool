// Interface icons from Lucide (lucide.dev, ISC licence), inlined at build time so the
// tool still runs offline from one file. Sized by CSS (.ic, 1em) and coloured by
// currentColor, so each icon takes the size and colour of the text around it.
import editSvg from 'lucide-static/icons/pencil.svg?raw'
import saveSvg from 'lucide-static/icons/save.svg?raw'
import settingsSvg from 'lucide-static/icons/settings.svg?raw'
import starSvg from 'lucide-static/icons/star.svg?raw'
import xSvg from 'lucide-static/icons/x.svg?raw'
import arrowUpSvg from 'lucide-static/icons/arrow-up.svg?raw'
import arrowDownSvg from 'lucide-static/icons/arrow-down.svg?raw'
import folderOpenSvg from 'lucide-static/icons/folder-open.svg?raw'

const clean = (svg, name) =>
  svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\s+/g, ' ')
    .replace(/class="[^"]*"/, `class="ic ic-${name}" aria-hidden="true" focusable="false"`)
    .replace(/ width="24"/, '')
    .replace(/ height="24"/, '')
    .replace(/> </g, '><')
    .trim()

export const ICON = {
  edit: clean(editSvg, 'edit'),
  save: clean(saveSvg, 'save'),
  settings: clean(settingsSvg, 'settings'),
  star: clean(starSvg, 'star'),
  x: clean(xSvg, 'x'),
  up: clean(arrowUpSvg, 'up'),
  down: clean(arrowDownSvg, 'down'),
  folder: clean(folderOpenSvg, 'folder'),
}
