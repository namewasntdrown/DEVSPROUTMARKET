Создай полный UX/UI дизайн web-платформы в Figma для NFT launchpad только на блокчейне TON. 
Это должен быть не лендинг, а полноценный продуктовый сайт уровня launchpad / creator platform / mint infrastructure tool.

Главная задача:
спроектировать платформу, которая по механике и глубине похожа на LaunchMyNFT, но полностью адаптирована под TON-экосистему и визуально НЕ является копией. 
Сделай дизайн современным, премиальным, технологичным, крипто-нативным, но чистым, дорогим и удобным.
Используй только TON-ориентированную логику, термины и пользовательские сценарии.

==================================================
1. ОБЩАЯ КОНЦЕПЦИЯ ПРОДУКТА
==================================================

Название проекта:
TON NFT Launchpad / TON Mint Studio / TON Collection Factory
(можешь выбрать более сильное бренд-имя в стиле web3, но оно должно звучать как самостоятельный продукт)

Суть платформы:
это no-code / low-code платформа для создателей NFT-коллекций на TON, где можно:
- подключить TON-кошелёк
- создать новую коллекцию
- загрузить готовые NFT-ассеты
- сгенерировать коллекцию из трейтов
- настроить mint page
- настроить allowlist / presale / public sale
- задеплоить коллекцию
- управлять ею после запуска
- просматривать коллекции в каталоге
- использовать дополнительные инструменты для коллекций

Важно:
механика продукта должна ощущаться как mature NFT launchpad, а не как “одностраничный сайт”.
Нужно показать масштаб, доверие, инфраструктурность, продуманность продукта.

==================================================
2. ВИЗУАЛЬНОЕ НАПРАВЛЕНИЕ
==================================================

Стиль:
- premium dark UI
- современный web3 SaaS + launchpad aesthetics
- clean futuristic minimalism
- акценты TON-brand style: холодные синие, ледяные cyan/sky оттенки, графит, черный, стекло, soft glow
- без кислотного хаоса, без дешёвого “crypto casino”
- должно выглядеть как продукт для серьёзных создателей, студий и web3-команд

Настроение:
- технологичность
- точность
- надежность
- premium infrastructure
- speed + simplicity
- ощущение “самый удобный способ запустить NFT collection на TON”

Использовать:
- крупную типографику в hero-блоках
- много воздуха
- авто-лейауты
- мягкие тени
- glassmorphism только умеренно
- карточки с тонкими бордерами
- аккуратные state chips / badges / tags
- понятные формы и wizard-экраны
- качественную иерархию
- микроанимации и prototype interactions нужно предусмотреть в дизайне

Не использовать:
- прямое копирование launchmynft.io
- перегруженные neon gradients
- дешёвые NFT-обезьяны как основа визуала
- хаотичную сетку
- устаревший web3 visual noise

==================================================
3. ДИЗАЙН-СИСТЕМА
==================================================

Сразу создай полноценную design system:
- color tokens
- typography scale
- spacing system
- border radius system
- elevation / shadows
- grid / layout system
- icon set
- button system
- form system
- tabs
- pills / chips
- dropdowns
- tables
- cards
- modals
- drawers
- toasts
- steppers / progress indicators
- file upload zones
- wallet connection widgets
- filters
- stat widgets
- collection cards
- NFT cards
- skeleton loaders
- empty states
- success / warning / error states

Сделай компоненты:
- desktop first
- tablet adaptation
- mobile adaptation для ключевых экранов

==================================================
4. ИНФОРМАЦИОННАЯ АРХИТЕКТУРА
==================================================

Спроектируй следующие ключевые разделы сайта:

A. Home
B. Explore Collections
C. Collection Details / Mint Page
D. Create Collection (entry page)
E. Generate Collection wizard
F. Upload Assets wizard
G. Deploy / Review / Confirmation
H. User Dashboard / My Collections
I. Collection Management Panel
J. Sale Phases / Allowlist manager
K. Tools section
L. Docs / FAQ teaser pages
M. Wallet connect modal
N. Profile / Account / Activity states
O. Embedded mint widget preview page
P. Error / empty / maintenance / sold out states

==================================================
5. HEADER / NAVIGATION
==================================================

Сделай верхнюю навигацию, похожую по уровню функциональности на launchpad-продукт:

Логотип слева

Пункты меню:
- Explore
- Create
- Tools
- Docs
- FAQ
- Support

Справа:
- network badge: TON Mainnet
- Connect Wallet button
- после подключения: wallet chip + avatar/menu

У пункта Tools сделай dropdown megamenu.

==================================================
6. TOOLS DROPDOWN (TON VERSION)
==================================================

Сделай TON-адаптацию инструментов, как у launchpad-платформы:

Раздел Tools должен содержать карточки/пункты:
- Snapshot Holders
- Airdrop NFTs
- Update Metadata
- Burn NFTs
- Mint Single NFT
- Allowlist Manager
- Reveal Manager
- Collection Analytics
- Royalty / Marketplace Setup
- Embed Mint Widget

Каждый инструмент должен иметь:
- иконку
- короткое описание
- статус (Live / Beta / Soon)
- hover state
- CTA

==================================================
7. HOME PAGE
==================================================

Спроектируй очень сильную главную страницу.

Структура home page:

1. Hero section
- мощный headline:
  “The home of NFT creation on TON”
  или более сильная версия
- subheadline:
  no-code launchpad для запуска и управления NFT-коллекциями на TON
- primary CTA: Create Collection
- secondary CTA: Explore Collections
- tertiary micro-link: View Tools
- справа/на фоне: premium 3D/abstract visual с NFT cards, mint flow, TON wallet connection, collection dashboard preview
- floating metrics chips:
  total collections launched
  total NFTs minted
  total creators
  total TON volume
- badge: Built for TON ecosystem

2. Featured / Hot Collections
- карусель или горизонтальный grid
- карточки горячих коллекций
- cover
- collection avatar
- name
- price / mint status
- minted progress
- blockchain badge: TON
- tags: Hot, New, Live, Sold out
- quick CTA: View / Mint

3. What is the platform
- explain 2 core paths:
  Generate Collection
  Upload Own Assets
- две большие карточки с иконками, схемами и CTA

4. Why creators choose this
- 4–6 value props:
  no-code launch
  TON-native wallet connect
  flexible sale phases
  creator dashboard
  allowlist and public mint
  embed mint widget
  marketplace-ready metadata / contracts

5. How it works
- 4-step flow:
  Details → Generate/Upload → Review → Deploy
- каждая стадия с UI preview

6. TON ecosystem compatibility section
- show TON branding
- wallet compatibility row
- marketplace compatibility row
- metadata / standard compliance messaging
- trust language: built for TON-native NFT workflows

7. Tools showcase
- grid of tools with compact previews

8. FAQ preview
- 4–6 expandable items

9. Footer
- Explore
- Create
- Tools
- Docs
- FAQ
- Terms
- Privacy
- Support
- X / Telegram / Discord links
- note about TON mainnet

==================================================
8. EXPLORE COLLECTIONS PAGE
==================================================

Нужен полноценный каталог коллекций, вдохновлённый launchpad UX.

Сделай страницу с:
- page title
- search bar
- filters row
- advanced filter drawer
- sort dropdown
- responsive card grid

Фильтры:
- Search by collection name
- Sort by: Recently Minted / Hot / Newest / Price Low to High / Price High to Low / Ending Soon
- Hide Sold Out
- Verified Only
- Has Socials
- Mint Status: Upcoming / Live / Ended / Sold Out
- Price range
- Supply range
- Category / tags
- Creator verified

Карточка коллекции:
- banner / cover image
- avatar
- collection name
- creator name
- verified badge
- supply / minted count
- progress bar
- mint price in TON
- start date
- status chip
- social icons
- CTA: View Collection

Добавь состояния:
- empty search
- no results
- loading skeleton
- sold out visual state
- hover state with subtle motion

==================================================
9. COLLECTION DETAILS / MINT PAGE
==================================================

Это одна из самых важных страниц.

Она должна выглядеть как отдельный branded mint page внутри платформы.

Структура:
1. Collection hero
- banner
- avatar
- title
- creator
- verified badge
- short description
- social icons
- website / Telegram / X links
- contract / collection address snippet with copy
- share button

2. Mint panel
- mint status: upcoming / live / sold out / ended
- countdown timer
- price in TON
- phase name
- per wallet limit
- supply progress
- minted / total
- quantity selector
- estimated total cost
- wallet status
- CTA mint button
- sold out / not eligible / wallet not connected states
- success mint modal
- pending tx modal
- failed tx modal

3. Sale phase / eligibility section
- current phase card
- next phase card
- user eligibility info:
  connected
  allowlisted or not
  holdings-based eligibility or not
  available mint allowance
- if user not eligible, show helpful message

4. Collection details tabs
- Overview
- Traits
- Roadmap
- Team
- FAQ
- Activity

5. NFT preview grid
- preview cards
- rarity / metadata preview tags
- reveal state if hidden
- blind mint state if metadata hidden
- gallery mint mode state if users can choose item

6. Mint mechanics variants
Создай в дизайне 3 варианта mint experience:
- Blind Mint
- Reveal Later
- Gallery Mint (user picks specific NFT)
Покажи все три в отдельных screens / states.

7. Activity / transparency block
- recent mints
- live feed
- wallet shortened
- time ago
- token IDs if available

==================================================
10. CREATE PAGE (ENTRY TO CREATION)
==================================================

Отдельная страница выбора сценария.

Должны быть 2 огромные product cards:

A. Upload Existing Collection
Описание:
для создателей, у которых уже готовы изображения и metadata

B. Generate Collection
Описание:
для тех, кто хочет собрать коллекцию из trait layers / attributes

Каждая карточка должна включать:
- title
- summary
- feature bullets
- difficulty chip
- estimated setup time
- CTA
- illustrative mockup

Также добавь:
- “Need help?” box
- docs links
- recommended format / supported assets
- TON-specific note about wallet + deploy process

==================================================
11. GENERATE COLLECTION FLOW
==================================================

Создай полноценный wizard flow для генерации коллекции.

Step 1 — Collection Details
Поля:
- Collection Name
- Symbol
- Collection Description
- Launch Date / Time
- Creator Name
- Creator Royalty %
- Mint Price (TON)
- Total Supply
- Base NFT Name pattern
- Category
- Tags
- Website
- Telegram
- X / Twitter
- Marketplace destination hint

Collection type / options:
- Standard TON NFT Collection
- Blind Mint
- Reveal Later
- Gallery Mint
- Open Edition
- Limited Edition
- Immutable metadata toggle
- Marketplace-ready toggle
- Royalty settings
- Split mint proceeds
- Split royalties

Advanced:
- metadata storage mode
- off-chain metadata URL setup
- collection slug
- custom mint page theme
- custom primary color
- allow embedded mint widget

Step 2 — Traits Upload
- drag and drop layers / folders
- upload trait categories
- show validation panel
- file format helper
- naming rules helper
- preview panel

Step 3 — Trait Rules / Logic
- rarity weights
- trait probability sliders
- mutually exclusive rules
- forced combinations
- guaranteed traits
- 1/1 legendary insertions
- duplicate prevention
- collection uniqueness validation
- warnings panel for impossible rules

Step 4 — Generate Preview
- preview generated NFTs
- rarity distribution charts
- supply validation
- duplicate scan
- metadata preview
- shuffle / regenerate
- lock rare items
- inspect individual generated item

Step 5 — Review Upload
- review all generated assets
- upload status
- progress bars
- file mapping table
- metadata status
- warnings and fixes

Step 6 — Deploy
- network: TON Mainnet
- wallet confirmation
- gas estimate block
- contract preview
- collection address placeholder
- deploy confirmation CTA
- pending transaction state
- deployment success state
- “View Mint Page” and “Manage Collection” CTAs

==================================================
12. UPLOAD EXISTING COLLECTION FLOW
==================================================

Сделай отдельный wizard, не такой же, а специально под готовые ассеты.

Step 1 — Details
- Collection Name
- Symbol
- Description
- Launch Date
- Mint Price
- Royalty %
- Supply
- Base NFT naming
- reveal / blind / gallery toggles
- social links
- revenue split
- metadata mode
- slug

Step 2 — Upload Assets
- dropzone for folder
- accepted structures:
  images only
  images + JSON metadata
  images + CSV metadata
- validation summary
- file count
- missing metadata warnings
- unsupported format warnings
- NFT editor preview
- manual metadata edit table
- ordered mint / random mint toggle
- shuffle preview

Step 3 — Review
- summary cards
- sample NFTs
- metadata validation
- mint logic summary
- sale settings summary

Step 4 — Deploy
- wallet sign
- transaction progress
- success state
- post-launch navigation

==================================================
13. USER DASHBOARD / MY COLLECTIONS
==================================================

После подключения кошелька нужен creator dashboard.

Сделай:
- overview page
- stats
- collections list
- quick actions

Блоки:
- Total Collections
- Live Collections
- Total Minted
- Revenue in TON
- Pending Launches
- Draft Collections

Collections table/cards:
- cover
- name
- status
- chain = TON
- supply
- minted
- revenue
- launch date
- quick actions: Manage / View / Edit / Copy Link

Также:
- drafts state
- no collections empty state
- filter by status
- search by name

==================================================
14. COLLECTION MANAGEMENT PANEL
==================================================

Нужен полноценный control panel для отдельной коллекции.

Сделай left sidebar navigation:
- Overview
- Branding
- Mint Settings
- Sale Phases
- Allowlist
- Metadata / Reveal
- NFTs
- Analytics
- Page Links
- Embed
- Payouts
- Settings
- Danger Zone

Overview tab:
- collection snapshot
- current phase
- minted progress
- revenue
- links
- recent activity

Branding tab:
- banner upload
- avatar upload
- description edit
- website
- Telegram
- X
- creator bio
- custom accent color
- theme preset

Mint Settings:
- price
- mint limits
- status toggles
- start/end times
- random / ordered mint
- gallery mode toggle
- reveal later toggle
- immutable metadata notice

NFTs tab:
- list/grid of NFTs
- preview
- metadata edit states
- add NFTs
- manual corrections
- special/bonus NFT insertion
- hidden/revealed flags

Payouts:
- primary wallet
- split wallets
- share %
- claimed / unclaimed amounts
- withdraw button
- transaction history

==================================================
15. SALE PHASES / ALLOWLIST MANAGER
==================================================

Это один из ключевых продуктовых экранов.
Сделай его очень сильным и сложным.

Нужна логика по аналогии с mature launchpad:
- до 10 sale phases
- sequential and overlapping phases
- editable start / end date
- editable price
- global phase supply cap
- per-wallet mint limit
- current phase highlight
- upcoming phases timeline
- phase status chips

Типы фаз:
- Public
- Allowlist
- OG / Early Supporters
- Partner Community
- Holder Access
- Team / Private

Типы eligibility механик для TON:
- address-based allowlist
- NFT holder allowlist
- token-gated access
- custom invite code / claim code
- manual approval list

Для каждой фазы покажи:
- phase card
- edit modal
- duplicate phase
- disable phase
- phase analytics
- wallets count
- minted count
- conversion rate
- revenue

Allowlist manager:
- paste addresses
- upload CSV
- segment lists
- wallet validity check
- remove duplicates
- set per-user mint cap
- set special price
- export list
- import history
- search wallet

Также сделай:
- user eligibility preview
- “how this phase looks on mint page” preview panel
- warnings if phases overlap incorrectly
- price lock toggle
- status timeline visualization

==================================================
16. METADATA / REVEAL EXPERIENCE
==================================================

Сделай отдельный раздел для reveal mechanics.

Покажи состояния:
- hidden pre-reveal
- placeholder artwork
- reveal countdown
- ready to reveal
- reveal confirmation modal
- revealed collection state

Metadata tools:
- preview JSON
- edit metadata
- upload replacement media where permitted
- immutable lock visual
- warnings if reveal is irreversible

==================================================
17. PAGE LINKS / SHARE
==================================================

Сделай экран с:
- main mint page URL
- short share link
- copy button
- QR code
- social share buttons
- referral / tracking parameter example
- campaign links

==================================================
18. EMBED MINT WIDGET
==================================================

Сделай экран для встраивания mint functionality на внешний сайт.

Нужно:
- widget preview
- light / dark variants
- button-only variant
- compact mint card
- code snippet area
- copy code
- documentation teaser
- note about TON wallet connection behavior inside embed

==================================================
19. ANALYTICS
==================================================

Нужна analytics page для коллекции:
- total minted
- total revenue in TON
- avg mint size
- wallet count
- mint velocity chart
- phase performance
- top referral/source
- recent transactions
- geographic / device proxy cards if надо как placeholder insights
- sale funnel:
  page views → wallet connects → eligible wallets → mints

==================================================
20. WALLET CONNECT EXPERIENCE
==================================================

Сделай очень качественный wallet connect flow.

Connect modal:
- headline
- secure connection note
- wallet options
- Tonkeeper
- MyTonWallet
- Tonhub
- OpenMask
- QR connect option
- browser wallet state
- mobile handoff state

После подключения:
- connected state in header
- wallet dropdown
- copy address
- view on explorer
- switch account
- disconnect

Также нужны состояния:
- wallet not installed
- connection pending
- rejected request
- wrong network / unavailable service
- success

==================================================
21. MICROINTERACTIONS / STATES
==================================================

Обязательно спроектируй:
- hover states
- active states
- focus states
- loading states
- upload progress
- wallet pending tx
- deployment progress
- minted success confetti-lite state
- sold out state
- no eligibility state
- no collections state
- no search results
- maintenance state
- 404 page
- tx failed state
- retry flow

==================================================
22. Figma DELIVERABLES
==================================================

Организуй Figma-файл профессионально:

Страницы в Figma:
1. Cover
2. Design System
3. Core Components
4. Marketing / Home
5. Explore
6. Collection / Mint
7. Create Flows
8. Dashboard
9. Collection Management
10. Analytics
11. Tools
12. Responsive
13. Prototype Flows

Используй:
- auto layout everywhere
- variables / styles / tokens
- component properties
- variants
- clean naming
- reusable cards and forms
- responsive constraints
- prototype links между ключевыми экранами

==================================================
23. ОБЯЗАТЕЛЬНЫЕ ЭКРАНЫ
==================================================

Сделай минимум следующие high-fidelity screens:

1. Home page
2. Explore collections
3. Collection mint page — live mint
4. Collection mint page — upcoming
5. Collection mint page — sold out
6. Create page
7. Generate flow step 1
8. Generate flow step 2
9. Generate flow step 3
10. Generate flow step 4
11. Generate flow deploy
12. Upload flow step 1
13. Upload flow step 2
14. Upload flow review
15. Upload flow deploy
16. Dashboard overview
17. My collections
18. Collection manager overview
19. Sale phases
20. Allowlist manager
21. Metadata / reveal
22. Analytics
23. Page links
24. Embed widget
25. Tools page
26. Wallet connect modal
27. Success / error / empty states page

==================================================
24. КОПИРАЙТ И UX-ТЕКСТ
==================================================

Сразу придумай realistic UI copy:
- headline’ы
- subheadline’ы
- CTA
- field labels
- helper text
- warnings
- transaction states
- empty states
- FAQ snippets
- trust-building texts

Тон текста:
- уверенный
- понятный
- продуктовый
- без лишнего жаргона
- web3-native, но не токсичный и не overly hyped

==================================================
25. ЧТО ОСОБЕННО ВАЖНО
==================================================

Самое важное:
- не делай просто красивый лендинг
- сделай ощущение полноценной инфраструктурной NFT-платформы
- механика должна быть глубокой
- UX должен быть лучше и чище, чем у типичного crypto launchpad
- интерфейс должен быть готов для реальной продуктовой разработки
- визуально это должен быть самостоятельный продукт для TON
- дизайн должен быть Figma-ready, dev-ready, system-ready

Финальный результат:
полный high-fidelity product design launchpad-платформы для NFT-коллекций на TON с реальной глубиной сценариев, сложным creator dashboard, mint page, creation wizards, allowlist/sale phases, tools и полноценной design system.