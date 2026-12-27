import { _electron as electron } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = path.join(root, 'tests', '.tmp')
const dataDir = path.join(tmp, 'e2e-data')
const sandbox = path.join(tmp, 'dota-sandbox')
const outDir = path.join(root, 'tests', 'output')
const realDota = process.env.DOTA_REAL_DIR || 'C:\\Program Files (x86)\\Steam\\steamapps\\common\\dota 2 beta'
const realModDir = path.join(realDota, 'game', 'dota_russian')

function log(msg) { console.log(`[e2e] ${msg}`) }
function assert(condition, message) { if (!condition) throw new Error(`ASSERT: ${message}`) }

function buildSandbox() {
  fs.rmSync(sandbox, { recursive: true, force: true })
  fs.rmSync(dataDir, { recursive: true, force: true })
  fs.mkdirSync(dataDir, { recursive: true })
  fs.mkdirSync(outDir, { recursive: true })
  const realDotaDir = path.join(realDota, 'game', 'dota')
  const sDota = path.join(sandbox, 'game', 'dota')
  fs.mkdirSync(path.join(sDota, 'cfg'), { recursive: true })
  fs.mkdirSync(path.join(sandbox, 'game', 'dota_russian'), { recursive: true })
  let linked = 0
  for (const name of fs.readdirSync(realDotaDir)) {
    const from = path.join(realDotaDir, name)
    const stat = fs.statSync(from)
    if (stat.isFile() && /^pak01_.*\.vpk$/.test(name)) {
      fs.linkSync(from, path.join(sDota, name))
      linked++
    }
  }
  for (const rel of ['steam.inf', 'cfg/boot.vcfg', 'cfg/configdefaults.pc.vcfg']) {
    const from = path.join(realDotaDir, rel)
    if (fs.existsSync(from)) {
      const to = path.join(sDota, rel)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(from, to)
    }
  }
  // Тест всегда стартует с английской озвучкой, независимо от текущего состояния реальной игры
  // (пользователь может держать установленный пак с AudioLanguage=russian).
  fs.writeFileSync(path.join(sDota, 'cfg', 'boot.vcfg'), '"boot"\n{\n\t"UILanguage"\t\t"russian"\n\t"AudioLanguage"\t\t"english"\n}\n', 'utf8')
  // Карты ландшафтов лежат в game/dota/maps/*.vpk — привязываем их к sandbox жёсткими ссылками (данные не копируются).
  const realMaps = path.join(realDotaDir, 'maps')
  const sMaps = path.join(sDota, 'maps')
  fs.mkdirSync(sMaps, { recursive: true })
  let mapsLinked = 0
  for (const name of fs.readdirSync(realMaps)) {
    if (!/^dota(_[a-z0-9]+)?\.vpk$/.test(name)) continue
    fs.linkSync(path.join(realMaps, name), path.join(sMaps, name))
    mapsLinked++
  }
  log(`sandbox ready: ${linked} VPK volumes + ${mapsLinked} terrain VPKs hard-linked, writes go to ${path.join(sandbox, 'game', 'dota_russian')}`)
}

async function run() {
  const realBootPath = path.join(realDota, 'game', 'dota', 'cfg', 'boot.vcfg')
  const realAutoexecPath = path.join(realDota, 'game', 'dota', 'cfg', 'autoexec.cfg')
  const realBefore = {
    mod: fs.existsSync(realModDir) ? fs.readdirSync(realModDir).sort() : [],
    springMtime: fs.statSync(path.join(realDota, 'game', 'dota', 'maps', 'dota_spring.vpk')).mtimeMs,
    boot: fs.existsSync(realBootPath) ? fs.readFileSync(realBootPath, 'utf8') : '',
    autoexec: fs.existsSync(realAutoexecPath) ? fs.readFileSync(realAutoexecPath, 'utf8') : null
  }
  buildSandbox()
  const sandboxAutoexecPath = path.join(sandbox, 'game', 'dota', 'cfg', 'autoexec.cfg')
  // Имитируем autoexec.cfg после прошлой версии приложения: пользовательская строка + наша старая пара.
  fs.writeFileSync(
    sandboxAutoexecPath,
    '// user setting\n// Dota Customizer: не объединять модели предметов с телом героя (в матче ломались ткань и материалы)\ndota_combine_models 0\n',
    'utf8'
  )
  const env = { ...process.env, DOTA_CUSTOMIZER_DATA_DIR: dataDir, DOTA_CUSTOMIZER_GAME_DIR: sandbox }
  const app = await electron.launch({ args: ['out/main/index.js'], cwd: root, env, timeout: 60000 })
  const page = await app.firstWindow()
  const errors = []
  page.on('console', (msg) => {
    // 404 по картинке — штатный случай: карточка показывает заглушку (у части старых предметов нет иконки в pak01).
    if (msg.type() === 'error' && !/Failed to load resource.*(404|400)/i.test(msg.text())) errors.push(msg.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  const shot = async (name) => { await page.waitForTimeout(1150); await page.screenshot({ path: path.join(outDir, name) }) }
  const sidebar = () => page.locator('aside').first()
  const nav = (name) => sidebar().locator('nav button').filter({ hasText: name }).first()
  const dialog = () => page.locator('[role="dialog"]')
  const card = (name) => page.locator(`[role="button"][aria-label^="${name}"]`).first()
  const itemCard = (id) => page.locator(`[role="button"][data-item-id="${id}"]`).first()
  const slotButton = (name) => page.locator('aside.panel button').filter({ hasText: name }).first()
  const RARITY_RANK = { immortal: 100, arcana: 95, exalted: 90, legendary: 65, genuine: 60, ancient: 58, collector: 56, seasonal: 55, mythical: 50, rare: 40, unusual: 35, uncommon: 25, common: 20 }
  const mainScroller = () => page.locator('main .scroll-thin').first()
  const cardRarities = async () => page.locator('[role="button"][data-rarity]').evaluateAll((els) => els.map((e) => e.getAttribute('data-rarity')))
  const assertSortedByRarity = (rarities, label) => {
    assert(rarities.length > 0, `${label}: items present`)
    for (let i = 1; i < rarities.length; i++) {
      const prev = RARITY_RANK[rarities[i - 1]] || 0
      const cur = RARITY_RANK[rarities[i]] || 0
      assert(prev >= cur, `${label}: rarity order broken at ${i} (${rarities[i - 1]} before ${rarities[i]})`)
    }
  }
  const assertPageScrolls = async (label, x = 880, y = 560) => {
    await mainScroller().waitFor({ state: 'attached', timeout: 5000 })
    const before = await mainScroller().evaluate((el) => ({ top: el.scrollTop, sh: el.scrollHeight, ch: el.clientHeight }))
    if (before.sh <= before.ch + 20) {
      log(`layout ok: ${label} (fits ${before.ch}px viewport)`)
      return
    }
    let after = before.top
    for (let attempt = 0; attempt < 3 && after <= before.top + 40; attempt++) {
      // Иногда колесо, попавшее в только что появившуюся карточку с hover-анимацией, не прокручивает страницу.
      await page.mouse.move(x + attempt * 80, y - attempt * 40)
      await page.mouse.wheel(0, 700)
      await page.waitForTimeout(450)
      after = await mainScroller().evaluate((el) => el.scrollTop)
    }
    assert(after > before.top + 40, `${label}: wheel must scroll the page (${before.top} -> ${after})`)
    await mainScroller().evaluate((el) => el.scrollTo(0, 0))
    await page.waitForTimeout(250)
    log(`scroll ok: ${label} (${before.ch}px viewport, ${before.sh}px content)`)
  }
  const openCategory = async (title) => {
    await nav('Создать пак').click()
    await page.waitForSelector('text=Выберите категорию')
    await page.locator(`button:has(h3:text-is("${title}"))`).click()
    await page.waitForSelector(`h1:text-is("${title}")`)
    await page.waitForTimeout(750)
  }
  const confirmAdd = async () => {
    await page.getByRole('button', { name: /^Применить/ }).click()
    await dialog().waitFor()
    await dialog().getByRole('button', { name: /Добавить в пак/ }).click()
    await dialog().waitFor({ state: 'detached' })
    await page.waitForTimeout(350)
  }

  try {
    await page.waitForSelector('text=Выберите категорию', { timeout: 120000 })
    await page.waitForTimeout(500)
    const createText = await page.locator('main').innerText()
    assert(createText.includes('Постройки') && createText.includes('Ландшафты') && createText.includes('Курьеры') && createText.includes('Погода'), 'all installable categories are present')
    assert(!createText.includes('Фоны') && !createText.includes('Звуки') && !createText.includes('Игровой интерфейс'), 'preview-only categories are not shown')
    await shot('01-create.png')
    await assertPageScrolls('главная «Создать пак»')
    log('app initialized with real Dota 2 resources')

    // --- 1. Invoker: real slots, rarity sort, application, duplicate update, edit from pack ---
    await page.getByRole('button', { name: /Открыть каталог героев/ }).click()
    await page.waitForSelector('text=Герои Dota 2')
    await page.waitForTimeout(500)
    await shot('02-heroes.png')
    await assertPageScrolls('каталог героев')
    const heroSearch = page.getByLabel('Поиск героя')
    await heroSearch.fill('invoker')
    await page.waitForTimeout(250)
    assert(await page.locator('button:has(h3:text-is("Invoker"))').count() === 1, 'search invoker returns one card')
    await heroSearch.fill('')
    await page.waitForTimeout(250)
    const invokerCard = page.locator('button:has(h3:text-is("Invoker"))').first()
    await invokerCard.locator('button[aria-label="Добавить в избранное"]').click()
    await page.waitForTimeout(200)
    assert(await invokerCard.locator('button[aria-label="Убрать из избранного"]').count() === 1, 'hero favorite toggled')
    log('hero catalog: search and favorite work')

    await invokerCard.click()
    await page.waitForSelector('text=Редактор героя', { timeout: 20000 })
    await page.waitForTimeout(900)
    await page.waitForFunction(
      () => {
        const imgs = Array.from(document.querySelectorAll('img')).filter((i) => i.src.includes('/hero/invoker/selection'))
        return imgs.length >= 2 && imgs.some((i) => i.complete && i.naturalWidth > 0 && Number(getComputedStyle(i).opacity) > 0.99)
      },
      null,
      { timeout: 8000 }
    )
    const slotsText = await page.locator('aside.panel').innerText()
    for (const slot of ['Голова', 'Плечи', 'Руки', 'Спина', 'Пояс', 'Forge Spirits', 'Персонаж']) {
      assert(slotsText.includes(slot), `Invoker has slot ${slot}`)
    }
    const headRarities = await cardRarities()
    assertSortedByRarity(headRarities, 'Invoker / Голова')
    assert((await page.getByLabel('Сортировка предметов').inputValue()) === 'rarity', 'hero editor default sort is rarity')
    await assertPageScrolls('редактор героя', 980, 500)

    await card('Hood of Endless Intellect').click()
    await slotButton('Плечи').click()
    await page.waitForSelector('[role="button"][aria-label^="Crest of the Burning Cabal"]')
    await card('Crest of the Burning Cabal').click()
    await slotButton('Forge Spirits').click()
    await page.waitForSelector('[role="button"][aria-label^="Iceforged Spirit"]')
    await card('Iceforged Spirit').click()
    await mainScroller().evaluate((el) => el.scrollTo(0, 0))
    await page.waitForTimeout(550)
    await shot('03-hero-selected.png')
    assert((await page.locator('body').innerText()).includes('Выбрано 3 слота'), 'three slots selected')
    log('Invoker editor: real slots incl. Forge Spirits, three items selected')

    await slotButton('Плечи').click()
    await page.waitForSelector('[role="button"][aria-label^="Crest of the Burning Cabal"]')
    await card('Crest of the Burning Cabal').locator('button[aria-label="Добавить в избранное"]').click()
    await page.waitForTimeout(200)

    await page.getByRole('button', { name: /^Применить/ }).click()
    await dialog().waitFor()
    const dialogText = await dialog().innerText()
    assert(dialogText.includes('Добавить конфигурацию в пак?'), 'add modal title')
    for (const name of ['Hood of Endless Intellect', 'Crest of the Burning Cabal', 'Iceforged Spirit']) assert(dialogText.includes(name), `apply modal lists ${name}`)
    await page.waitForTimeout(300)
    await shot('04-apply-modal.png')
    await dialog().getByRole('button', { name: /Добавить в пак/ }).click()
    await dialog().waitFor({ state: 'detached' })
    await page.waitForTimeout(400)
    log('apply modal -> Invoker configuration added to pack')

    // Duplicate update: same hero is updated, not duplicated
    await nav('Создать пак').click()
    await page.getByRole('button', { name: /Открыть каталог героев/ }).click()
    await page.locator('button:has(h3:text-is("Invoker"))').first().click()
    await page.waitForSelector('text=Редактор героя')
    await page.waitForTimeout(700)
    await slotButton('Спина').click()
    await itemCard('4233').click()
    await slotButton('Голова').click()
    await card('Hood of Endless Intellect').click()
    await slotButton('Плечи').click()
    await card('Crest of the Burning Cabal').click()
    await slotButton('Forge Spirits').click()
    await card('Iceforged Spirit').click()
    await page.getByRole('button', { name: /^Применить/ }).click()
    await dialog().waitFor()
    assert((await dialog().innerText()).includes('Обновить конфигурацию в паке?'), 'duplicate shows update title')
    await dialog().getByRole('button', { name: /Обновить в паке/ }).click()
    await dialog().waitFor({ state: 'detached' })
    await page.waitForTimeout(400)
    await nav('Пак Dota 2').click()
    await page.waitForSelector('text=Общий пак изменений')
    await page.waitForTimeout(500)
    assert(await page.locator('h3:text-is("Invoker")').count() === 1, 'duplicate updated, still one Invoker config')
    assert((await page.locator('main').innerText()).includes('4 слота'), 'updated subtitle has 4 slots')
    log('re-adding same hero updated existing configuration (no duplicate)')

    // Edit from pack
    await page.locator('[role="button"]').filter({ has: page.locator('h3:text-is("Invoker")') }).first().click()
    await page.waitForSelector('text=Редактирование из пака')
    await page.waitForTimeout(700)
    assert((await page.locator('body').innerText()).includes('Выбрано 4 слота'), 'editor prefilled with 4 selections')
    await slotButton('Голова').click()
    await page.waitForSelector('[role="button"][aria-label^="Hood of Endless Intellect"]')
    await card('Hood of Endless Intellect').click()
    await page.getByLabel('Поиск по предметам слота').fill('Stylish Wizard')
    await page.waitForSelector('[role="button"][aria-label^="Stylish Wizard\'s Topnot"]')
    await card('Stylish Wizard\'s Topnot').click()
    await page.getByRole('button', { name: /^Применить/ }).click()
    await dialog().waitFor()
    assert((await dialog().innerText()).includes('Обновить конфигурацию в паке?'), 'edit modal title')
    await dialog().getByRole('button', { name: /Сохранить в паке/ }).click()
    await page.waitForSelector('text=Общий пак изменений', { timeout: 10000 })
    await page.waitForTimeout(650)
    assert(await page.locator('h3:text-is("Invoker")').count() === 1, 'still one Invoker config after edit')
    assert((await page.locator('main').innerText()).includes('Stylish Wizard\'s Topnot'), 'edited item visible in pack')
    await shot('05-pack.png')
    log('edit from pack: prefilled, saved back, no duplicate')

    // --- 2. Juggernaut arcana (hero_base + entity_model + particles) ---
    await nav('Создать пак').click()
    await page.getByRole('button', { name: /Открыть каталог героев/ }).click()
    await heroSearch.fill('juggernaut')
    await page.waitForTimeout(250)
    await page.locator('button:has(h3:text-is("Juggernaut"))').first().click()
    await page.waitForSelector('text=Редактор героя')
    await page.waitForTimeout(800)
    await slotButton('Базовый образ').click()
    await page.waitForSelector('[role="button"][data-item-id="9059"]')
    const arcanaCard = itemCard('9059')
    const arcanaText = await arcanaCard.innerText()
    assert(/Частично|Поддерживается/.test(arcanaText) && !arcanaText.includes('Скоро'), `Bladeform Legacy must be installable (${arcanaText.replace(/\n/g, ' ')})`)
    await arcanaCard.click()
    await page.getByRole('button', { name: /^Применить/ }).click()
    await dialog().waitFor()
    const arcanaDialog = await dialog().innerText()
    assert(arcanaDialog.includes('Bladeform Legacy') && !arcanaDialog.includes('будет пропущена'), 'arcana is added as installable configuration')
    await dialog().getByRole('button', { name: /Добавить в пак/ }).click()
    await dialog().waitFor({ state: 'detached' })
    await page.waitForTimeout(350)
    log('arcana Bladeform Legacy selected and added to pack')

    // --- 3. Crystal Maiden persona ---
    await nav('Создать пак').click()
    await page.getByRole('button', { name: /Открыть каталог героев/ }).click()
    await heroSearch.fill('crystal maiden')
    await page.waitForTimeout(250)
    await page.locator('button:has(h3:text-is("Crystal Maiden"))').first().click()
    await page.waitForSelector('text=Редактор героя')
    await page.waitForTimeout(800)
    await slotButton('Персонаж').click()
    await page.waitForSelector('[role="button"][data-item-id="19205"]')
    const personaCard = itemCard('19205')
    assert(!(await personaCard.innerText()).includes('Скоро'), 'persona must be installable')
    await personaCard.click()
    await page.getByRole('button', { name: /^Применить/ }).click()
    await dialog().waitFor()
    assert(!(await dialog().innerText()).includes('будет пропущена'), 'persona modal has no skip warning')
    await dialog().getByRole('button', { name: /Добавить в пак/ }).click()
    await dialog().waitFor({ state: 'detached' })
    await page.waitForTimeout(350)
    log('persona Conduit of the Blueheart selected and added to pack')

    // --- 3b. Techies: Unusual Powdersled Rookery Cannon — Frostbloom ---
    await nav('Создать пак').click()
    await page.getByRole('button', { name: /Открыть каталог героев/ }).click()
    await heroSearch.fill('techies')
    await page.waitForTimeout(250)
    await page.locator('button:has(h3:text-is("Techies"))').first().click()
    await page.waitForSelector('text=Редактор героя')
    await page.waitForTimeout(800)
    await slotButton('Оружие').click()
    await page.waitForSelector('[role="button"][data-item-id="12834-unusual-frostbloom"]')
    const frostbloomCannon = itemCard('12834-unusual-frostbloom')
    const frostbloomText = await frostbloomCannon.innerText()
    assert(frostbloomText.includes('Unusual Powdersled Rookery Cannon') && frostbloomText.includes('Frostbloom'), `Techies Frostbloom card present (${frostbloomText.replace(/\n/g, ' ')})`)
    assert(frostbloomText.includes('Поддерживается'), 'Techies Frostbloom cannon is installable')
    await frostbloomCannon.click()
    await page.getByRole('button', { name: /^Применить/ }).click()
    await dialog().waitFor()
    const frostbloomDialog = await dialog().innerText()
    assert(frostbloomDialog.includes('Unusual Powdersled Rookery Cannon — Frostbloom') && !frostbloomDialog.includes('будет пропущена'), 'Techies Frostbloom modal has no skip warning')
    await dialog().getByRole('button', { name: /Вернуться к редактированию/ }).click()
    await dialog().waitFor({ state: 'detached' })
    log('Techies: Unusual Powdersled Rookery Cannon — Frostbloom selectable and installable')

    // --- 4. Attack effects: ONLY emblems ---
    await openCategory('Эффекты атак')
    await page.waitForTimeout(300)
    assert((await page.getByLabel('Сортировка').inputValue()) === 'rarity', 'category default sort is rarity')
    const attackIds = await page.locator('[role="button"][data-item-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-item-id')))
    assert(attackIds.length === 4, `attack effects contain exactly 4 emblems (got ${attackIds.length}: ${attackIds.join(',')})`)
    assert(attackIds.every((id) => ['13453', '18379', '18393', '18394'].includes(id)), 'attack effects contain only Diretide emblems')
    assert((await page.locator('main').innerText()).includes('Четыре эмблемы Диртайда с собственным эффектом атаки'), 'category is labelled as emblems only')
    await itemCard('13453').click()
    await mainScroller().evaluate((el) => el.scrollTo(0, 0))
    await page.waitForTimeout(400)
    await shot('08-attack-effects.png')
    await confirmAdd()
    log('attack effects: only 4 emblems, yellow Diretide emblem added')

    // --- 5. Structures: separate installable page ---
    await openCategory('Постройки')
    const structureText = await page.locator('main').innerText()
    assert(!structureText.includes('установка пока не поддерживается'), 'structures are installable now')
    await page.getByLabel('Поиск по категории').fill('Тёмный карнавал')
    await page.waitForTimeout(400)
    await itemCard('37187').click()
    assert(!(await itemCard('37187').innerText()).includes('Скоро'), 'Dark Carnival Radiant tower is installable')
    await confirmAdd()
    await openCategory('Постройки')
    await assertPageScrolls('страница построек')
    await shot('08b-structures.png')
    log('structures page: built-in tower selected and added')

    // --- 6. Courier ---
    await openCategory('Курьеры')
    await page.getByLabel('Поиск по категории').fill('Drodo')
    await page.waitForTimeout(400)
    await itemCard('10003').click()
    await confirmAdd()
    log('courier Drodo the Druffin added')

    // --- 7. Ward ---
    await openCategory('Варды')
    await page.getByLabel('Поиск по категории').fill('Slayer')
    await page.waitForTimeout(400)
    await itemCard('10006').click()
    await confirmAdd()
    log('ward Slayer\'s Glare added')

    // --- 8. Weather: installed Dota particle plus weather/light profiles in the map VPK ---
    await openCategory('Погода')
    const rainCard = itemCard('10706')
    assert((await rainCard.innerText()).includes('Поддерживается'), 'Weather Rain is installable')
    await rainCard.click()
    await confirmAdd()
    log('Weather Rain added')

    // --- 9. Terrain (maps/dota.vpk) ---
    await openCategory('Ландшафты')
    const terrainCard = itemCard('11171')
    assert((await terrainCard.innerText()).includes('Поддерживается'), 'spring terrain is installable')
    await terrainCard.click()
    await page.getByRole('button', { name: /^Применить/ }).click()
    await dialog().waitFor()
    assert((await dialog().innerText()).includes('Весенний ландшафт'), 'terrain confirmation shows selected terrain')
    await dialog().getByRole('button', { name: /Добавить в пак/ }).click()
    await dialog().waitFor({ state: 'detached' })
    await page.waitForTimeout(350)
    log('spring terrain added')

    // --- Pack overview ---
    await nav('Пак Dota 2').click()
    await page.waitForSelector('text=Общий пак изменений')
    await page.waitForTimeout(600)
    const packRows = await page.locator('main h3').count()
    assert(packRows === 9, `pack contains 9 configurations (got ${packRows})`)
    assert(!(await page.locator('main').innerText()).includes('будут пропущены'), 'pack has no configs that will be skipped')
    await shot('09-pack-all.png')
    log(`pack overview: ${packRows} configurations, none skipped`)

    // --- Favorites ---
    await nav('Избранное').click()
    await page.waitForSelector('h1:text-is("Сохранённое")')
    await page.waitForTimeout(500)
    assert((await page.locator('main').innerText()).includes('Crest of the Burning Cabal'), 'favorite item listed')
    await page.getByRole('button', { name: /^Герои/ }).click()
    await page.waitForTimeout(300)
    assert((await page.locator('main').innerText()).includes('Invoker'), 'favorite hero listed')
    await page.getByRole('button', { name: /^Предметы/ }).click()
    await page.waitForTimeout(250)
    await shot('09b-favorites.png')
    log('favorites page works')

    // --- Install everything ---
    await nav('Пак Dota 2').click()
    await page.waitForSelector('text=Общий пак изменений')
    await page.getByRole('button', { name: /Загрузить пак в Dota 2/ }).click()
    await dialog().waitFor()
    await dialog().getByRole('button', { name: 'Готово', exact: true }).waitFor({ timeout: 150000 })
    const installText = await dialog().innerText()
    await shot('10-install-success.png')
    assert(installText.includes('pak30_dir.vpk'), 'install report shows pak30_dir.vpk')
    assert(!installText.includes('Пропущено'), 'install report has no skipped configurations')
    assert(!installText.includes('Частично'), 'install report has no partial configurations — everything installs in full')
    log('install dialog finished')
    const pakPath = path.join(sandbox, 'game', 'dota_russian', 'pak30_dir.vpk')
    const mapPath = path.join(sandbox, 'game', 'dota_russian', 'maps', 'dota.vpk')
    assert(fs.existsSync(pakPath), 'sandbox pak30_dir.vpk written')
    assert(fs.existsSync(mapPath), 'sandbox maps/dota.vpk written')
    const vpkMod = await import('../src/main/game/vpk.ts')
    const bytes = fs.readFileSync(pakPath)
    const verified = vpkMod.verifyVpkBuffer(bytes)
    assert(verified.ok, `pak30 verifies: ${verified.error || 'ok'}`)
    const index = vpkMod.parseVpkIndex(bytes)
    const paths = index.entries.map((e) => e.path)
    for (const expected of [
      'models/heroes/invoker/invoker_hair.vmdl_c',
      'models/heroes/invoker/invoker_shoulder.vmdl_c',
      'models/heroes/invoker/invoker_cape.vmdl_c',
      'models/heroes/invoker/forge_spirit.vmdl_c',
      'particles/econ/attack/attack_modifier_empty.vpcf_c',
      'models/heroes/juggernaut/juggernaut.vmdl_c',
      'models/heroes/crystal_maiden/crystal_maiden.vmdl_c',
      'models/props_structures/tower_good.vmdl_c',
      'particles/rain_fx/econ_rain.vpcf_c',
      'models/props_gameplay/donkey.vmdl_c',
      'models/props_gameplay/donkey_dire.vmdl_c',
      'models/props_gameplay/donkey_wings.vmdl_c',
      'models/props_gameplay/donkey_dire_wings.vmdl_c',
      'models/courier/baby_rosh/babyroshan.vmdl_c',
      'models/courier/smeevil_mammoth/smeevil_mammoth.vmdl_c',
      'models/props_gameplay/default_ward.vmdl_c',
      'particles/ui_mouseactions/selected_ring.vpcf_c'
    ]) assert(paths.includes(expected), `installed VPK overrides stock path ${expected}`)
    // Содержимое нескольких ключевых целей
    const checkVpk = new vpkMod.VpkArchive(pakPath)
    assert(checkVpk.read('models/heroes/juggernaut/juggernaut.vmdl_c')?.length > 100000, 'Juggernaut arcana body copied into stock hero path')
    assert(checkVpk.read('models/heroes/crystal_maiden/crystal_maiden.vmdl_c')?.length > 10000, 'Crystal Maiden persona body copied into stock hero path')
    assert(checkVpk.read('models/props_gameplay/donkey.vmdl_c')?.length > 10000, 'courier ground model installed')
    assert(checkVpk.read('models/props_gameplay/donkey_dire.vmdl_c')?.length > 10000, 'courier dire ground model installed')
    assert(checkVpk.read('models/props_gameplay/donkey_wings.vmdl_c')?.length > 10000, 'courier flying model installed')
    assert(checkVpk.read('models/props_gameplay/donkey_dire_wings.vmdl_c')?.length > 10000, 'courier dire flying model installed')
    assert(checkVpk.read('models/courier/baby_rosh/babyroshan.vmdl_c')?.length > 10000, 'equipped paid courier model path also shows the selected courier')
    assert(checkVpk.read('models/courier/smeevil_mammoth/smeevil_mammoth.vmdl_c')?.length > 10000, 'alternate courier style model path also shows the selected courier')
    assert(checkVpk.read('models/props_gameplay/default_ward.vmdl_c')?.length > 1000, 'ward model installed')
    // Эмблема: кольцо выбора героя вызывает эффект Diretide, а эффекты предметов прикреплены к моделям.
    const ringData = checkVpk.read('particles/ui_mouseactions/selected_ring.vpcf_c')
    assert(ringData && ringData.toString('latin1').includes('fall20_emblem_effect.vpcf'), 'selection ring particle carries the Diretide emblem effect as a child')
    // Эффект атаки эмблемы: корневая частица атаки дальнобойного героя (Shadow Fiend) остаётся на месте,
    // а attack_modifier_fall20 добавляется её дочерней частицей.
    const atkWrap = checkVpk.read('particles/units/heroes/hero_nevermore/nevermore_base_attack.vpcf_c')
    assert(atkWrap && atkWrap.toString('latin1').includes('attack_modifier_fall20.vpcf') && atkWrap.toString('latin1').includes('nevermore_base_attack_a.vpcf'), 'ranged hero attack particle keeps its stock root and gains the emblem attack modifier as a child')
    let attackTargetsWithFx = 0
    for (const p of paths) {
      if (!p.endsWith('.vpcf_c') || !p.startsWith('particles/units/heroes/')) continue
      const d = checkVpk.read(p)?.toString('latin1') || ''
      if (d.includes('attack_modifier_fall20.vpcf')) attackTargetsWithFx++
    }
    assert(attackTargetsWithFx > 20, `attack effect applied to all ranged heroes (${attackTargetsWithFx} projectile particles)`)
    const soundFiles = paths.filter((p) => p.startsWith('soundevents/'))
    assert(soundFiles.length > 0, `soundevents rewritten for arcana/persona sounds and voice lines (${soundFiles.length} files)`)
    log(`attack + sound: ${attackTargetsWithFx} projectile particles with emblem attack modifier, ${soundFiles.length} soundevents files`)
    let injectedModels = 0
    let surfaceModels = 0
    for (const p of paths) {
      if (!p.endsWith('.vmdl_c')) continue
      const d = checkVpk.read(p)?.toString('latin1') || ''
      if (d.includes('particle_cfg_list')) {
        injectedModels++
        if (d.includes('mm_surface')) surfaceModels++
      }
    }
    assert(injectedModels > 0, `models carry particle_create effects via particle_cfg_list (${injectedModels})`)
    assert(surfaceModels > 0, `wearable effect models have surface hitboxes (${surfaceModels})`)
    const iconPaths = paths.filter((p) => p.startsWith('panorama/images/spellicons/') || p.startsWith('panorama/images/heroes/'))
    assert(iconPaths.length > 0, `arcana/persona ability icons and hero pictures are installed (${iconPaths.length})`)
    const oneIcon = checkVpk.read(iconPaths.find((p) => p.startsWith('panorama/images/spellicons/')) || iconPaths[0])
    assert(oneIcon && oneIcon.length > 500, 'installed ability icon carries texture bytes')
    log(`effects attached: selection ring emblem + ${injectedModels} models with particle_cfg_list + ${iconPaths.length} icons/pictures`)
    checkVpk.close()
    const sandboxAutoexecAfterInstall = fs.existsSync(sandboxAutoexecPath) ? fs.readFileSync(sandboxAutoexecPath, 'utf8') : ''
    assert(sandboxAutoexecAfterInstall.includes('r_draw_selected_ring 1'), 'autoexec.cfg enables r_draw_selected_ring 1 so the emblem ring is drawn')
    assert(sandboxAutoexecAfterInstall.includes('cl_weather 2'), 'autoexec.cfg forces the selected Weather Rain (cl_weather 2) for training/demo modes')
    assert(sandboxAutoexecAfterInstall.includes('// user setting'), 'autoexec.cfg keeps user lines')
    assert(!/^\s*dota_combine_models\s+"?0"?\s*$/m.test(sandboxAutoexecAfterInstall), 'install removes old dota_combine_models 0 line so the game model combiner keeps item cloth working')
    assert(!sandboxAutoexecAfterInstall.includes('не объединять модели предметов'), 'install removes the old Dota Customizer combine comment')
    log('autoexec.cfg: r_draw_selected_ring 1 added, old dota_combine_models 0 removed (model combining stays enabled)')
    const mapBytes = fs.readFileSync(mapPath)
    const mapVerified = vpkMod.verifyVpkBuffer(mapBytes)
    assert(mapVerified.ok, `maps/dota.vpk verifies: ${mapVerified.error || 'ok'}`)
    const mapIndex = vpkMod.parseVpkIndex(mapBytes)
    const mapPaths = mapIndex.entries.map((e) => e.path)
    assert(mapPaths.includes('maps/dota.vmap_c'), 'terrain map vmap is renamed to stock maps/dota.vmap_c')
    for (const shared of ['maps/dota.gnv', 'maps/dota.vhcg', 'maps/dota.trm', 'maps/dota/world_visibility.vvis_c', 'maps/dota/world_physics.vrman_c', 'maps/dota/world_physics.vmdl_c']) {
      assert(mapPaths.includes(shared), `terrain map keeps shared base map file ${shared}`)
    }
    assert(mapPaths.every((p) => !/dota_spring/i.test(p)), 'terrain entries carry no dota_spring paths')
    assert(mapPaths.length > 900, `terrain maps/dota.vpk carries the whole terrain overlay (${mapPaths.length} entries, ${(mapBytes.length / 1024 / 1024).toFixed(1)} MB)`)
    const mapArchive = new vpkMod.VpkArchive(mapPath)
    const entityLump = mapArchive.read('maps/dota/entities/default_ents.vents_c')
    assert(entityLump, 'weather map entity lump is present')
    assert(entityLump.toString('latin1').includes('particles/rain_fx/econ_rain.vpcf'), 'weather particle is embedded in the map light zones')
    mapArchive.close()
    const installedEntryCount = verified.entries
    log(`VPK verified: ${verified.entries} files, ${(bytes.length / 1024).toFixed(0)} KB; terrain maps/dota.vpk: ${mapIndex.entries.length} entries, ${(mapBytes.length / 1024 / 1024).toFixed(1)} MB`)
    // Без переключения AudioLanguage игра не монтирует dota_russian (именно поэтому моды не появлялись в игре).
    const sandboxBootPath = path.join(sandbox, 'game', 'dota', 'cfg', 'boot.vcfg')
    const sandboxBootAfterInstall = fs.readFileSync(sandboxBootPath, 'utf8')
    assert(/"AudioLanguage"\s+"russian"/i.test(sandboxBootAfterInstall), 'install switches AudioLanguage to russian so dota_russian is mounted')
    assert(/"UILanguage"\s+"russian"/i.test(sandboxBootAfterInstall), 'UILanguage is preserved when pinning AudioLanguage')
    log('boot.vcfg: AudioLanguage pinned to russian for mounting dota_russian')
    const realAfterInstall = fs.readdirSync(realModDir).sort()
    assert(JSON.stringify(realAfterInstall) === JSON.stringify(realBefore.mod), 'real Dota mod folder was not modified')
    log('real Dota installation untouched')

    await dialog().getByRole('button', { name: 'Готово', exact: true }).click()
    await dialog().waitFor({ state: 'detached' })
    await page.waitForTimeout(900)
    const installedText = await page.locator('main').innerText()
    assert(installedText.includes('Пак загружен в Dota 2'), 'installed banner shown')
    assert(installedText.includes('pak30_dir.vpk') && installedText.includes('+ ландшафт'), 'installed banner names pak30 and the generated terrain/weather map')
    assert(installedText.includes('В игре: установлено') || installedText.includes('В игре: частично'), 'pack cards show installed states')
    assert(!installedText.includes('В игре: пропущено'), 'no config was skipped during install')
    await mainScroller().evaluate((el) => el.scrollTo(0, 0))
    await shot('11-pack-installed.png')
    log('all 9 configurations installed (pak30 + terrain map + weather)')

    // --- Simulated Dota 2 update: incremental check + automatic rebuild ---
    const steamInfPath = path.join(sandbox, 'game', 'dota', 'steam.inf')
    const steamInfOld = fs.readFileSync(steamInfPath, 'utf8')
    const clientBefore = Number((/ClientVersion=(\d+)/.exec(steamInfOld) || [])[1] || 7034)
    const clientAfter = clientBefore + 1
    fs.writeFileSync(steamInfPath, steamInfOld.replace(/ClientVersion=\d+/, `ClientVersion=${clientAfter}`).replace(/ServerVersion=\d+/, `ServerVersion=${clientAfter}`), 'utf8')
    await nav('Настройки').click()
    await page.waitForSelector('h1:text-is("Игра, хранилище и безопасность")')
    await page.getByRole('button', { name: /Проверить обновления Dota 2/ }).click()
    await page.waitForFunction(
      ({ from, to }) => {
        const t = document.body.innerText
        return t.includes('Dota 2 обновилась') || t.includes('Пак пересобран автоматически') || t.includes(`сборка ${from} → ${to}`) || t.includes('Обновлений Dota 2 нет')
      },
      { from: clientBefore, to: clientAfter },
      { timeout: 120000 }
    ).catch(() => {})
    await page.waitForTimeout(1500)
    const updatedBody = await page.locator('body').innerText()
    assert(updatedBody.includes('Dota 2 обновилась') || updatedBody.includes('Пак пересобран автоматически'), 'update check reports Dota 2 update')
    await nav('Пак Dota 2').click()
    await page.waitForSelector('text=Общий пак изменений')
    await page.waitForTimeout(700)
    const updateBanner = await page.locator('main').innerText()
    assert(updateBanner.includes(`сборка ${clientBefore} → ${clientAfter}`), 'pack page shows update banner with versions')
    assert(updateBanner.includes('Пак пересобран автоматически'), 'pack page reports automatic rebuild')
    assert(fs.existsSync(pakPath) && fs.existsSync(mapPath), 'rebuilt pak and terrain map exist')
    assert(vpkMod.parseVpkIndex(fs.readFileSync(pakPath)).entries.length === installedEntryCount, `rebuilt VPK keeps ${installedEntryCount} files`)
    assert(vpkMod.verifyVpkBuffer(fs.readFileSync(mapPath)).ok, 'rebuilt terrain map verifies')
    await mainScroller().evaluate((el) => el.scrollTo(0, 0))
    await shot('12-pack-update-banner.png')
    log('incremental update flow: update detected, all compatible configs rebuilt (pak + map/weather)')

    // --- Cleanup extra paks: keep only the installed pack and terrain map ---
    const extraPak = path.join(sandbox, 'game', 'dota_russian', 'pak31_dir.vpk')
    const extraPakVol = path.join(sandbox, 'game', 'dota_russian', 'pak31_000.vpk')
    const reservedPak = path.join(sandbox, 'game', 'dota_russian', 'pak64_dir.vpk')
    fs.writeFileSync(extraPak, 'old-mod-pak')
    fs.writeFileSync(extraPakVol, 'old-mod-volume')
    fs.writeFileSync(reservedPak, 'reserved-slot')
    await nav('Настройки').click()
    await page.waitForSelector('h1:text-is("Игра, хранилище и безопасность")')
    await page.getByRole('button', { name: /Очистить лишние паки/ }).click()
    await dialog().waitFor()
    assert((await dialog().innerText()).includes('Очистить лишние паки?'), 'cleanup confirmation modal opens')
    await dialog().getByRole('button', { name: 'Очистить', exact: true }).click()
    await dialog().getByRole('button', { name: 'Готово', exact: true }).waitFor({ timeout: 30000 })
    assert((await dialog().innerText()).includes('Очистка завершена'), 'cleanup report shown')
    assert(!fs.existsSync(extraPak) && !fs.existsSync(extraPakVol), 'cleanup removes extra mod pak and its volume')
    assert(fs.existsSync(pakPath) && fs.existsSync(mapPath), 'cleanup keeps the installed pak and terrain map')
    assert(fs.existsSync(reservedPak), 'cleanup keeps reserved pak64 slot')
    await dialog().getByRole('button', { name: 'Готово', exact: true }).click()
    await dialog().waitFor({ state: 'detached' })
    fs.unlinkSync(reservedPak)
    log('cleanup button removed extra paks and kept only the installed pack + terrain map')

    // --- Restore everything ---
    await nav('Пак Dota 2').click()
    await page.waitForSelector('text=Общий пак изменений')
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: /Восстановить оригиналы/ }).first().click()
    await dialog().waitFor()
    await dialog().getByRole('button', { name: 'Готово', exact: true }).waitFor({ timeout: 30000 })
    assert(!fs.existsSync(pakPath), 'pak30_dir.vpk removed after restore')
    assert(!fs.existsSync(mapPath), 'maps/dota.vpk removed after restore')
    const sandboxBootAfterRestore = fs.readFileSync(sandboxBootPath, 'utf8')
    assert(/"AudioLanguage"\s+"english"/i.test(sandboxBootAfterRestore), 'restore returns original AudioLanguage (english)')
    log('boot.vcfg: original AudioLanguage restored')
    const sandboxAutoexecAfterRestore = fs.existsSync(sandboxAutoexecPath) ? fs.readFileSync(sandboxAutoexecPath, 'utf8') : ''
    assert(!sandboxAutoexecAfterRestore.includes('r_draw_selected_ring 1'), 'restore removes r_draw_selected_ring 1 from autoexec.cfg')
    assert(!sandboxAutoexecAfterRestore.includes('cl_weather 2'), 'restore removes cl_weather 2 from autoexec.cfg')
    assert(!/^\s*dota_combine_models\s+"?0"?\s*$/m.test(sandboxAutoexecAfterRestore), 'restore removes dota_combine_models 0 from autoexec.cfg')
    log('autoexec.cfg: emblem ring line removed on restore, old model-combine line stays gone')
    await dialog().getByRole('button', { name: 'Готово', exact: true }).click()
    await dialog().waitFor({ state: 'detached' })
    await page.waitForTimeout(800)
    const restoredText = await page.locator('main').innerText()
    assert(!restoredText.includes('Пак загружен в Dota 2'), 'installed banner gone after restore')
    log('restore removed pak30 and terrain map, originals untouched')

    // --- Settings + scroll + update check ---
    await nav('Настройки').click()
    await page.waitForSelector('h1:text-is("Игра, хранилище и безопасность")')
    await page.waitForTimeout(600)
    await shot('13-settings.png')
    await assertPageScrolls('страница настроек')
    const settingsText = await page.locator('main').innerText()
    assert(settingsText.includes('Установка найдена и прочитана') && settingsText.includes('Языковая папка и файлы пака'), 'settings content present')
    assert(settingsText.includes('Отсутствие блокировки не гарантируется'), 'disclaimer present in settings')
    await page.getByRole('button', { name: /Проверить обновления Dota 2/ }).click()
    await page.waitForTimeout(1200)
    assert((await page.locator('body').innerText()).includes('Обновлений Dota 2 нет'), 'update check reports no changes')
    log('settings and update check work')

    const realAfter = fs.readdirSync(realModDir).sort()
    assert(JSON.stringify(realAfter) === JSON.stringify(realBefore.mod), 'real Dota mod folder untouched at end')
    assert(fs.statSync(path.join(realDota, 'game', 'dota', 'maps', 'dota_spring.vpk')).mtimeMs === realBefore.springMtime, 'real terrain VPK untouched')
    assert(fs.existsSync(realBootPath) ? fs.readFileSync(realBootPath, 'utf8') === realBefore.boot : true, 'real Dota boot.vcfg untouched by sandbox test')
    assert(fs.existsSync(realAutoexecPath) ? fs.readFileSync(realAutoexecPath, 'utf8') === realBefore.autoexec : realBefore.autoexec === null, 'real Dota autoexec.cfg untouched by sandbox test')
    assert(errors.length === 0, `no renderer errors: ${errors.join(' | ')}`)
    log('ALL E2E CHECKS PASSED')
  } catch (error) {
    try { await page.screenshot({ path: path.join(outDir, 'e2e-failure.png') }) } catch { /* ignore */ }
    console.error('[e2e] FAILED:', error.message)
    if (errors.length) console.error('[e2e] console errors:', errors.slice(0, 8).join('\n'))
    process.exitCode = 1
  } finally {
    await app.close().catch(() => {})
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1 })
