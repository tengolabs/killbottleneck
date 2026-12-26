// Novinky vydání — pár bodů do zvonečku, česky a anglicky.
//
// Richard 18. 8. 2026: „zpráva z githubu je moc dlouhá a ještě v angličtině,
// já bych chtěl jenom pár bodů, něco jako dáváme na Discord."
//
// ⚠️ PLNÍ SE RUČNĚ PŘI VYDÁNÍ, stejnými body, jaké jdou do anotace tagu
// (sekce „Novinky:" — z ní čerpá cloud/release-announce.sh pro Discord).
// Klíč je PŘESNÝ tag, jak ho hlásí KB_VERSION. Když pro verzi záznam není,
// pošle se jen holé „aktualizováno na X" — nikdy se nic nevymýšlí.
//
// Tři až pět bodů, každý jedna věta, jazykem uživatele. Ne changelog.
module.exports = {
  "v1.23.0": {
    cs: [
      "Nový záměr s vámi asistent nejdřív probere: navrhne postup po etapách s důvody a projekt založí, až řeknete.",
      "Když u nového úkolu řeknete den („na středu“, „za čtrnáct dní“), úkol se s tím dnem opravdu založí.",
      "Asistent odpovídá podrobněji a vysvětluje proč; jednoduché pokyny vyřídí dál krátce.",
      "Když něco neumí, třeba poslat SMS nebo zavolat, řekne to hned a připraví vám text nebo připomínku.",
      "Asistent vidí čekající žádosti o jiný termín a u nepřítomností říká jméno.",
    ],
    en: [
      "The assistant talks a new plan through with you first: it proposes stages with the reasons and creates the project when you say so.",
      "When you name a day for a new task (\"on Wednesday\", \"in two weeks\"), the task is really created with that day.",
      "The assistant answers in more detail and explains why; simple instructions stay short.",
      "When it cannot do something, such as sending a text message or calling, it says so right away and prepares the text or a reminder.",
      "The assistant sees waiting requests for another deadline and names the person who is away.",
    ],
  },
  "v1.22.0": {
    cs: [
      "Projekt předáte kolegovi v okně Sdílet dole: stane se vlastníkem, dozví se to ve zvonečku a vy zůstanete spolusprávcem.",
      "Když vám někdo vrátí hotový úkol k dopracování, přijde vám upozornění.",
      "Okno Sdílet ukazuje lidi jménem, a když ho vlastník otevře z titulní stránky, má v něm i celou organizaci a veřejný odkaz.",
      "Šablony v galerii mají svoje obrázky.",
      "Úkol smazaný v Základu zůstane smazaný, i když do 7 sekund obnovíte stránku nebo přejdete na jinou adresu; dřív se mohl vrátit.",
    ],
    en: [
      "Hand a project over to a colleague at the bottom of the Share window: they become the owner, find it in the bell, and you stay a co-manager.",
      "When somebody puts your finished task back for more work, you get a notification.",
      "The Share window shows people by name, and opened from the home page it gives the owner the whole organization and the public link as well.",
      "Templates in the gallery have their own pictures.",
      "A task deleted in Everyday stays deleted even when you reload the page or go to another address within 7 seconds; before, it could come back.",
    ],
  },
  "v1.21.0": {
    cs: [
      "Kartu v Kanbanu na stránce Úkoly přetáhnete do jiného sloupce, na telefonu ji podržte prstem; hláška nabídne Vrátit.",
      "Pořadí ve sloupci Kanbanu určuje termín: nahoře je nejbližší, úkoly bez termínu jsou dole.",
      "Odkazy v horní liště se v užším okně už neusekávají, Asistent a Dokumenty tam mají jen ikonu.",
      "Časová osa ukazuje pro stejný filtr stejné úkoly jako tabulka.",
      "Na otázku, jak se co dělá, se asistent podívá do návodu častěji než dřív.",
    ],
    en: [
      "Drag a card on the Kanban on the Tasks page to another column; on a phone hold it with a finger; the notice offers Undo.",
      "The order inside a Kanban column follows the due date: the nearest on top, tasks without a due date at the bottom.",
      "The links in the top bar are no longer cut off in a narrower window, where Assistant and Documents show only their icon.",
      "The timeline shows the same tasks as the table for the same filter.",
      "When you ask how something is done, the assistant opens the user guide more often than before.",
    ],
  },
  "v1.20.0": {
    cs: [
      "killBottleneck jde připojit k ChatGPT a dalším asistentům na webu: okno Připojit AI agenta má novou záložku s adresou ke zkopírování a přihlásíte se v prohlížeči.",
      "Připojený asistent odpoví na „Co mám dnes?“ a hledá napříč projekty.",
      "Můj účet má novou část Připojené aplikace: vidíte, co je připojené a co to naposledy dělalo, a jedním kliknutím přístup ukončíte.",
      "Správce ve Správě organizace vypne, aby si členové připojovali AI agenty a používali API klíče.",
    ],
    en: [
      "killBottleneck connects to ChatGPT and other assistants on the web: the Connect AI agent window has a new tab with an address to copy, and you sign in in the browser.",
      "A connected assistant answers \"What do I have today?\" and searches across projects.",
      "My account has a new part, Connected apps: you see what is connected and what it did last, and end the access with one click.",
      "In Organization settings an administrator can switch off that members connect AI agents and use API keys.",
    ],
  },
  "v1.19.2": {
    cs: [
      "Smazaný úkol v Základu jde 7 sekund vrátit tlačítkem Vrátit.",
      "Spolupracovník přidá úkol pod cíl projektu nebo pod svůj vlastní úkol, pod cizí úkol už ne.",
      "Ikona aplikace na ploše telefonu otevře vaše zobrazení a panel asistenta z Expertu se při přechodu do Základu zavře.",
      "Okno Vzhled se na telefonu posouvá jako celek a nic z něj nepřetéká.",
    ],
    en: [
      "A task deleted in Everyday can be brought back with Undo for 7 seconds.",
      "A collaborator adds a task under the project's goal or under a task of their own, no longer under somebody else's.",
      "The app icon on a phone's home screen opens your view, and the assistant panel from Expert closes when you switch to Everyday.",
      "The Appearance window scrolls as one on a phone and nothing spills out of it.",
    ],
  },
  "v1.19.1": {
    cs: [
      "Když asistentovi píše hodně lidí najednou, zprávy počkají, až na ně přijde řada, místo aby se aplikace zastavila.",
      "Když je plno, asistent to řekne, text vám vrátí do políčka a karta počká na vaše Ano.",
      "Karta asistenta u úkolu vždy napíše, ve kterém projektu je, a ve velkých projektech je hotová rychleji.",
      "Než asistent přepíše vaši stránku po čtení sdíleného projektu, fotky nebo PDF, zeptá se kartou.",
      "Asistent ví, komu z pravidla chodí upozornění, a když v pravidle mění jednu věc, ostatní zůstane.",
    ],
    en: [
      "When many people write to the assistant at once, the messages wait for their turn instead of stopping the app.",
      "When it is full, the assistant says so, your text goes back to the input box and a card waits for your Yes.",
      "The assistant's card always says which project a task is in, and in big projects it is ready sooner.",
      "Before the assistant rewrites your page after reading a shared project, a photo or a PDF, it asks with a card.",
      "The assistant knows whom a rule notifies, and when it changes one thing in a rule, the rest stays.",
    ],
  },
  "v1.19.0": {
    cs: [
      "Nová úroveň Základ ukáže projekty jako rozhovory a úkoly jako jednoduchý seznam s jedním políčkem dole na úkol, zprávu nebo otázku asistentovi; zapnete ji tlačítkem Zobrazení v horní liště.",
      "Zobrazení se teď jmenují Základ, Soustředění (dřív Zjednodušené zobrazení) a Expert (dřív Celá aplikace) a přepínač mezi nimi najdete v každém z nich.",
      "Kdo v projektu spolupracuje, přidá si vlastní úkoly, naplánuje svou práci a přejmenuje nebo smaže úkol, který sám přidal.",
    ],
    en: [
      "A new level, Everyday, shows projects like conversations and tasks as a simple list with one field at the bottom for a task, a message or a question to the assistant; switch to it with View in the top bar.",
      "The views are now called Everyday, Focus (formerly Simplified view) and Expert (formerly Full app), and each of them has the switch between them.",
      "A collaborator in a project adds their own tasks, plans their own work, and renames or deletes a task they added themselves.",
    ],
  },
  "v1.18.8": {
    cs: [
      "Zpět po „Opravit“ v mapě s poškozeným spojením se zase uloží — odpojené spojení se vrátí místo hlášky „Změny nejsou uložené“.",
    ],
    en: [
      "Undo after “Repair” in a map with a broken connection is saved again — the detached connection comes back instead of “Changes are not saved”.",
    ],
  },
  "v1.18.7": {
    cs: [
      "Asistent se u stejně pojmenovaných úkolů, projektů a lidí zeptá, které myslíte, a karta řekne, pod čím úkol je.",
      "Karta asistenta před potvrzením ukáže celou změnu: co přibude, co zmizí a co přesně pravidlo udělá.",
      "Dlouhý text napíše asistent celý; když se odpověď nevejde, řekne to a nabídne pokračování.",
      "E-mail s oznámením se neztratí, ani když pošta chvíli nejde, a o velké změně v projektu se dozví všichni.",
      "Odkaz z e-mailu vás po přihlášení dovede přímo k danému úkolu nebo události.",
    ],
    en: [
      "When several tasks, projects or people share a name, the assistant asks which one you mean, and the card says what the task stands under.",
      "Before you confirm, the assistant's card shows the whole change: what is added, what disappears and exactly what a rule will do.",
      "The assistant writes a long text whole; when an answer does not fit, it says so and offers to continue.",
      "A notification e-mail is not lost when the mail is down for a while, and a big change in a project reaches everybody.",
      "A link in an e-mail takes you straight to the task or event once you sign in.",
    ],
  },
  "v1.18.6": {
    cs: [
      "Můj den se na telefonu i vedle otevřeného asistenta vejde na šířku a štítky se nepřekrývají.",
      "Nabídky u řádku se na telefonu otevírají nad tlačítkem „+“, ne pod ním.",
      "„Dnes chybí“ ukazuje jméno člověka místo e-mailu.",
      "Otázka asistenta s uvozovkami dorazí celá a neprovedená karta řekne důvod bez „Error“.",
    ],
    en: [
      "My day fits the width of a phone and the space beside the open assistant, and its badges no longer overlap.",
      "On a phone, the menus of a row open above the “+” button, not under it.",
      "“Away today” shows the person's name instead of the e-mail address.",
      "An assistant's question with quotation marks arrives whole, and a card that was not carried out gives the reason without “Error”.",
    ],
  },
  "v1.18.5": {
    cs: [
      "Organizace vypisuje v „Kde to nejvíc stojí“ stejná úzká hrdla jako mapa — i úkol po termínu, na který nic nečeká.",
      "PDF Organizace má všechny řádky, ne jen prvních deset, a faktura se stáhne vždy v jazyce, ve kterém byla vystavena.",
      "Správce vidí u seznamu lidí záznamy času smazaných členů a stáhne je jako CSV.",
      "API odmítne příliš dlouhý název nebo popis, místo aby ho potichu zkrátilo; když agent naplánuje den na cizím úkolu, řešitel dostane oznámení.",
      "Prázdné Úkoly bez projektu nabídnou „Založit první projekt“ a asistent ukáže v dokumentech i faktury.",
    ],
    en: [
      "“Where it stalls most” on Organisation lists the same bottlenecks as the map — an overdue task with nothing waiting on it included.",
      "The PDF of Organisation carries every row, not just the first ten, and an invoice always downloads in the language it was issued in.",
      "Administrators see the time entries of deleted members next to the list of people and can download them as CSV.",
      "The API refuses a title or a description that is too long instead of cutting it silently; when an agent plans a day on somebody else's task, that person is notified.",
      "Empty Tasks without a project offer “Create the first project”, and the assistant's documents show invoices too.",
    ],
  },
  "v1.18.4": {
    cs: [
      "Úkoly: export do CSV má zase data, hledání najde i slovo v popisu a prázdný výsledek nabídne „Zrušit filtr“.",
      "Opakovaný úkol po odškrtnutí řekne, kdy se vrátí. Opakování u termínu od někoho jiného změní jen ten, kdo termín zadal, nebo vlastník projektu.",
      "Sdílení projektu už nepřepíše práci kolegy a klávesa Delete maže přesně to, co koš na kartě.",
      "Asistent v telefonu si po zavření nechá rozepsanou zprávu, přílohu i hlasovku a pozdní odpověď vás nevrací do starého rozhovoru.",
      "Nápad vložený do projektu si nechá termín i plán a zůstane v Mém dni.",
    ],
    en: [
      "Tasks: the CSV export has data again, the search finds words in descriptions and an empty result offers “Clear the filter”.",
      "A repeating task you tick off says when it comes back. Repetition of a due date set by somebody else can be changed only by that person or the project owner.",
      "Sharing a project no longer overwrites a colleague's work, and the Delete key removes exactly what the bin on the card does.",
      "On a phone, the assistant keeps the message you are writing, the attachment and the recording after it is closed, and a late answer no longer pulls you back to the old conversation.",
      "An idea put into a project keeps its due date and plan and stays in My day.",
    ],
  },
  "v1.18.3": {
    cs: [
      "Bezpečnostní aktualizace: k záznamům, které zůstaly po smazaném účtu (faktury, historie přihlášení, klienti, komentáře), se dostane jen přihlášený člověk.",
    ],
    en: [
      "Security update: records left after a deleted account (invoices, sign-in history, clients, comments) can only be reached by a signed-in person.",
    ],
  },
  "v1.18.2": {
    cs: [
      "Odznak úzkého hrdla se na telefonu otevře ťuknutím a pruh Rizika je pod názvem projektu.",
      "Kalendář vedle otevřeného asistenta ukáže celý týden a okno události se vždy vejde na obrazovku.",
      "Můj den se zalamuje podle šířky seznamu a hláška po odškrtnutí úkolu je na telefonu dvouřádková dole.",
      "Asistent ukáže přepis hlasovky hned, na kartách píše jména místo e-mailů a po odmítnutém zápisu nenechá prázdnou bublinu.",
    ],
    en: [
      "The bottleneck badge opens on a tap on a phone, and the Risks bar sits under the project title.",
      "The calendar beside the open assistant shows the whole week, and the event window always fits the screen.",
      "My day wraps by the width of the list, and the notice after ticking a task off is two lines at the bottom on a phone.",
      "The assistant shows a voice memo's transcript at once, names people instead of e-mails on its cards and leaves no empty bubble after a refused write.",
    ],
  },
  "v1.18.1": {
    cs: [
      "Asistent zná vzhled Papír, úzká hrdla pojmenuje česky a cíl projektu už nepočítá jako úkol.",
      "Nápad s termínem se v Mém dni ukáže hned, bez obnovení stránky; po archivaci projektu se úvodní věta napíše znovu.",
      "Karta projektu a dashboard počítají úkoly bez cíle projektu — na kartě je o jeden méně, nic nezmizelo.",
      "Rozepsanou připomínku k termínu uloží i hlavní tlačítko Uložit.",
      "Galerie šablon ukazuje, kolik pravidel automatizace kanban přináší; ve zjednodušeném zobrazení jsou nepřečtené zprávy tučně.",
    ],
    en: [
      "The assistant knows the Paper skin, names bottlenecks in your language and no longer counts the project goal as a task.",
      "An idea with a due date shows in My day at once, without a reload; after a project is archived the My day sentence is written again.",
      "The project card and the dashboard count tasks without the project goal — the card shows one fewer, nothing disappeared.",
      "A reminder being edited is saved by the main Save button too.",
      "The template gallery shows how many automation rules a kanban brings; in the simplified view unread messages are bold.",
    ],
  },
  "v1.18.0": {
    cs: [
      "Karta faktury od asistenta vystaví přesně to, co ukázala: když se mezitím změní klient, měna nebo účet, nic se nevystaví a asistent ukáže novou kartu.",
      "Úprava klienta už nesmaže jeho měnu a sazba DPH se třemi desetinnými místy (8,875 %) se počítá přesně.",
      "Nepřítomnost a schůzka si při úpravě drží všechny lidi i schválení; smazání kalendáře smaže všechny jeho události, nebo žádnou.",
      "Nápad přesunutý ze zásobníku do mapy se neztratí a poslední úprava mapy se uloží i při rychlém odchodu.",
      "Odpracovaný čas za dnešek a týden počítá jen čas uvnitř období.",
    ],
    en: [
      "An invoice card from the assistant issues exactly what it showed: if the client, currency or account changed meanwhile, nothing is issued and the assistant shows a new card.",
      "Editing a client no longer clears its currency, and a VAT rate with three decimals (8.875 %) is computed exactly.",
      "Time off and meetings keep all their people and the approval when edited; deleting a calendar deletes all its events or none.",
      "An idea moved from the buffer into a map is never lost, and the last edit of a map is saved even when you leave quickly.",
      "Worked time today and this week counts only the time inside the period.",
    ],
  },
  "v1.17.4": {
    cs: [
      "Ranní mail má obrázek dne vždycky: když se dnešní nepodaří nakreslit, přijde jiný dnešní nebo poslední dřívější obrázek místo prázdného místa.",
    ],
    en: [
      "Morning e-mails always carry a picture of the day: when today's cannot be drawn, another of today's or the latest earlier picture comes instead of an empty space.",
    ],
  },
  "v1.17.3": {
    cs: [
      "Měsíční opakování už nestáhne pozdější termín blíž: krok na 25. ledna s volbou „25. v měsíci“ zůstane na 25. ledna — v okně kroku i u asistenta.",
    ],
    en: [
      "A monthly repeat no longer pulls a later deadline closer: a step due 25 January set to \"the 25th\" stays on 25 January — in the step dialog and with the assistant.",
    ],
  },
  "v1.17.2": {
    cs: [
      "Měsíční opakování drží den v měsíci: „každý 31.“ v kratším měsíci připadne na poslední den a pak se vrátí na 31. Den jde zvolit v pravidle („dne … v měsíci“).",
      "Datum, které neexistuje (třeba 30. února), se neuloží. Import projektu ho vymaže a řekne kolik.",
      "Přehled na Domů počítá všechny vaše úkoly, i ve velké firmě.",
    ],
    en: [
      "Monthly repeats keep their day of the month: \"every 31st\" falls on the last day of a shorter month and comes back to the 31st. Pick the day in the rule (\"on day … of the month\").",
      "A date that does not exist (like 30 February) is not saved. A project import clears it and says how many.",
      "The overview on Home counts all your tasks, in a big company too.",
    ],
  },
  "v1.17.1": {
    cs: [
      "Asistent se zeptá, než si něco uloží do paměti, mezi nápady nebo do dokumentu, když v rozhovoru četl text, který mohl napsat někdo jiný (sdílená nebo týmová mapa).",
      "Ranní a týdenní mail už nehlásí „nic po termínu“, když máte krok po termínu jen přeplánovaný na pozdější den.",
      "Žádost o změnu termínu na stejný den, jaký už termín má, se odmítne s vysvětlením a neblokuje ostatní žadatele.",
      "Iniciály v kolečkách se správně zobrazí i u jména, které začíná emoji.",
    ],
    en: [
      "The assistant asks before saving something to its memory, your ideas or a document when the conversation read text someone else could have written (a shared or team map).",
      "The morning and weekly e-mails no longer say \"nothing overdue\" when a step past its deadline is only planned for a later day.",
      "A due date change request for the day the step is already due is refused with an explanation and no longer blocks other requesters.",
      "Initials in the avatar circles show correctly for a name that starts with an emoji.",
    ],
  },
  "v1.17.0": {
    cs: [
      "V Tréninku mozku je nová záložka Testy: osobnost (Velká pětice), logické uvažování, emoční inteligence a pracovní styl s týmovou rolí.",
      "Výsledek je popis slovy a body po oblastech, žádné číslo IQ; u každého testu uvidíte předchozí pokusy a změnu od minula.",
      "Výsledky vidíte jen vy. Pracovní styl můžete jedním tlačítkem ukázat týmu a uvidíte, jaké role v týmu chybí.",
      "Křížek ve hře nebo testu vás vrátí na seznam, kde jste byli; zónu zavře až křížek na seznamu.",
    ],
    en: [
      "Brain training has a new Tests tab: personality (Big Five), reasoning, emotional intelligence and work style with your team role.",
      "The result is a description in words and points per area, no IQ number; every test shows your earlier attempts and the change since last time.",
      "Only you see your results. Your work style can be shown to the team with one button, and you see which roles the team is missing.",
      "The cross in a game or a test takes you back to the list you came from; only the cross on the list closes the zone.",
    ],
  },
  "v1.16.0": {
    cs: [
      "Přidání úkolu z řádku nebo rychlým zápisem na telefonu se ukládá mnohem rychleji — na pomalém telefonu do půl vteřiny místo jedné až čtyř, i u velkého projektu.",
      "Smazání a odložení úkolu z řádku je rychlejší zhruba dvakrát až čtyřikrát.",
      "Domů, Archiv a Moje mapa po změně znovu stahují jen projekty, které se změnily, ne všechny — u velkého účtu vteřiny místo více než minuty.",
    ],
    en: [
      "Adding a task from a row or through the quick entry on the phone saves much faster — on a slow phone within half a second instead of one to four, even in a large project.",
      "Deleting or stashing a task from a row is about two to four times faster.",
      "After a change Home, the Archive and My map download only the projects that changed, not all of them — on a large account seconds instead of more than a minute.",
    ],
  },
  "v1.15.0": {
    cs: [
      "Ranní sumář e-mailem je barevný: pozdrav podle toho, jaký vás čeká den, ilustrace, dlaždice s počty, série dní 🔥, graf týdne, odznaky a úkoly s odkazem přímo na ně.",
      "Denní souhrn upozornění má dlaždice s počty a upozornění seskupená na komentáře, přiřazení, termíny a hotovo.",
      "Nově každé pondělí ráno týdenní přehled: co jste minulý týden dokončili, graf po dnech, odznaky a co vás čeká. Vypnete ho v Nastavení → Notifikace.",
      "Přepínač „Ranní sumář e-mailem“ v Nastavení už ukazuje, co máte nastavené, a sumář jde vypnout.",
    ],
    en: [
      "The morning summary by e-mail is colourful: a greeting that matches your day, a picture, tiles with counts, your streak of days 🔥, a chart of the week, badges and tasks that link straight to themselves.",
      "The daily notification digest has tiles with counts and the notifications grouped into comments, assignments, deadlines and done.",
      "New every Monday morning: a weekly overview of what you finished last week, a chart by day, badges and what is coming up. Turn it off in Settings → Notifications.",
      "The \"Morning summary by e-mail\" switch in Settings now shows what you have set, and the summary can be turned off.",
    ],
  },
  "v1.14.0": {
    cs: [
      "Odškrtnutí úkolu, změna termínu nebo řešitele z řádku (Můj den, Úkoly, kalendář) se ukládá mnohem rychleji — na pomalém telefonu zhruba za pětinu vteřiny místo jedné až čtyř, i u velkého projektu.",
      "Stránka Úkoly po každé změně znovu stahuje jen projekty, které se změnily, ne všechny — u velkého účtu je to rozdíl vteřin proti desítkám vteřin.",
      "Když ve stejném projektu pracuje víc lidí najednou, akce z řádku si už nepřekážejí a po vlastní akci vidíte i čerstvé změny kolegů.",
    ],
    en: [
      "Ticking a task, changing its deadline or assignee from a row (My day, Tasks, the calendar) saves much faster — on a slow phone in about a fifth of a second instead of one to four, even in a large project.",
      "After every change the Tasks page downloads only the projects that changed, not all of them — on a large account that is seconds instead of tens of seconds.",
      "When several people work in the same project at once, row actions no longer get in each other's way, and after your own action you see your colleagues' fresh changes too.",
    ],
  },
  "v1.13.1": {
    cs: [
      "Okna z nabídky účtu (Můj účet, Vzhled, Pozvat, O aplikaci…) se dají ovládat klávesnicí — první stisk Tab už okno nezavře.",
      "Zadaný termín úkolu smí změnit jen zadavatel nebo vlastník projektu; server to teď hlídá i u požadavků poslaných mimo aplikaci.",
    ],
    en: [
      "Windows of the account menu (My account, Appearance, Invite, About…) can be used from the keyboard — the first Tab no longer closes the window.",
      "An assigned deadline can be changed only by its assigner or the owner of the project; the server now holds this for requests sent outside the app too.",
    ],
  },
  "v1.13.0": {
    cs: [
      "V telefonním zobrazení se dá všechno trefit prstem a plná verze na telefonu a tabletu se k tomu přiblížila: akce v řádku úkolu v Mém dni a v telefonním zobrazení, tlačítka pod okny i barvy a pole v okně úkolu jsou větší. Co bylo vidět jen po najetí myší (obnovení v Archivu, akce nápadu), je na dotykové obrazovce vidět pořád.",
      "Čáry k úkolům po termínu se v mapě po šesti vteřinách zastaví — zůstávají červené a čárkované a rozběhnou se, když na ně najedete. Otevřená mapa, na kterou nikdo nesahá, tak zaměstnává počítač mnohem méně.",
      "Stránka Úkoly se na počítači otevírá zhruba dvakrát rychleji, na telefonu asi o čtvrtinu, a filtry reagují svižněji, hlavně u většího počtu úkolů.",
      "Po zavření okna se kurzor klávesnice vrátí na tlačítko, které okno otevřelo; ikony mají jména pro čtečky obrazovky.",
    ],
    en: [
      "In the phone view everything can be hit with a finger and the full version on a phone or tablet got closer to it: the actions of a task row in My day and in the phone view, the buttons under windows and the colours and fields of the task window are bigger. What used to show only on hover (restore in the Archive, the actions of an idea) is always visible on a touch screen.",
      "Lines to overdue tasks stop after six seconds in the map — they stay red and dashed and run again when you point at them. An open map that nobody touches keeps the computer far less busy.",
      "The Tasks page opens about twice as fast on a computer, about a quarter faster on a phone, and the filters respond quicker, mostly with a larger number of tasks.",
      "After a window closes, the keyboard focus returns to the button that opened it; icons have names for screen readers.",
    ],
  },
  "v1.12.0": {
    cs: [
      "Jedna věc, jedno slovo: položka mapy se všude jmenuje „úkol“, pod ní „podúkol“ a nahoře „cíl projektu“ — v mapě, v Úkolech, v oznámeních, v nápovědě i u asistenta.",
      "Člověka vyberete všude ze stejného seznamu: vy nahoře, hledání psaním jména nebo e-mailu, u nepřítomných „pryč do…“. Místo e-mailu se ukazuje jméno.",
      "Tlačítko, které právě ukládá, se zamkne a ukáže, že aplikace pracuje — druhé kliknutí už nic nezdvojí.",
    ],
    en: [
      "One thing, one word: an item of a map is called a \"task\" everywhere, below it a \"subtask\" and on top the \"project goal\" — in the map, in Tasks, in notifications, in the help and in what the assistant says.",
      "A person is chosen from the same list everywhere: you on top, search by typing a name or an e-mail, \"away until…\" for those who are out. The name is shown instead of the e-mail.",
      "A button that is saving is locked and shows the app is working — a second click no longer doubles anything.",
    ],
  },
  "v1.11.0": {
    cs: [
      "Aplikace se ptá jen na to, co nejde vrátit — jedním oknem, které řekne jméno věci a co s ní zmizí. Enter v něm nic nesmaže.",
      "Všechno ostatní se provede hned a dole se na pár vteřin ukáže, co se stalo, s tlačítkem „Vrátit“: smazání kroku v mapě, archivace projektu, snížení přístupu, změna role.",
      "Dvoukroková tlačítka „Opravdu smazat“ zmizela; nově se aplikace zeptá u API klíče, komentáře, paměti asistenta a odebrání člověka ze sdílení.",
      "Mapa otevřená veřejným odkazem bez účtu je jen k prohlížení — návštěvník v ní nic nezmění ani na své obrazovce.",
    ],
    en: [
      "The app asks only about what cannot be taken back — in one window that names the thing and says what goes with it. Enter deletes nothing there.",
      "Everything else happens at once and for a few seconds a notice says what happened, with an \"Undo\" button: deleting a step in the map, archiving a project, a lower access level, a change of role.",
      "The two-step \"Really delete\" buttons are gone; the app now asks about an API key, a comment, the assistant's memory and removing a person from sharing.",
      "A map opened through its public link without an account is for looking only — a visitor cannot change anything in it, not even on their own screen.",
    ],
  },
  "v1.10.0": {
    cs: [
      "Nový vzhled: lišta, nabídky, okna a karty jsou ze skla a za stránkou svítí měkké světlo v barvách vašeho vzhledu — ve všech dvanácti vzhledech, světlých i tmavých.",
      "Obrazovky se plynule prolínají a okna i nabídky se otevírají měkce. Kdo má v systému zapnuté omezení pohybu nebo průhlednosti, dostane klidnou podobu bez nich.",
      "Na mapě se samo hýbe jen to, co je po termínu. Ostatní nehotové čáry stojí a rozběhnou se, když je vyberete nebo na ně najedete myší.",
      "Rozložení obrazovek ani texty se nezměnily — všechno najdete tam, kde bylo.",
    ],
    en: [
      "A new look: the top bar, menus, windows and cards are glass, and a soft light in your skin's colours glows behind the page — in all twelve skins, light and dark.",
      "Screens fade into each other and windows and menus open softly. If your system asks for less motion or less transparency, you get the calm version without them.",
      "On the map only what is overdue moves by itself. The other unfinished lines rest and start running when you select them or point at them.",
      "The layout of the screens and the texts have not changed — everything is where it was.",
    ],
  },
  "v1.9.0": {
    cs: [
      "„Dnes“ je den na vašem zařízení a platí všude stejně; stránka otevřená přes půlnoc se sama přepne na nový den.",
      "„Po termínu“ znamená všude totéž. Dlaždice na Domů přizná i úkoly, které máte naplánované na jiný den („+ 2 naplánované“), a oznámení řekne, kolik z nich máte naplánováno.",
      "Domů, Úkoly, Organizace, Moje mapa, Archiv i telefon se samy obnoví, když kolega nebo asistent změní některý projekt — bez ručního načítání.",
      "Každé okno se zavírá stejně: křížkem, klávesou Esc, klepnutím vedle i tlačítkem zpět. Zpět s otevřenou nabídkou už neodejde ze stránky.",
      "Relax na telefonu: výběr scén už nezakrývá křížek a na úzkém displeji není nic uříznuté.",
    ],
    en: [
      "\"Today\" is the day on your device and means the same everywhere; a page left open over midnight moves to the new day by itself.",
      "\"Overdue\" means the same everywhere. The tile on Home admits the tasks you planned for another day (\"+ 2 planned\") and the notice says how many of them you have planned.",
      "Home, Tasks, Organisation, My map, Archive and the phone reload by themselves when a colleague or the assistant changes a project — no manual refresh.",
      "Every window closes the same way: the cross, Esc, a press beside and the back button. Back with a menu open no longer leaves the page.",
      "Relax on the phone: the scene picker no longer covers the cross and nothing is cut off on a narrow screen.",
    ],
  },
  "v1.8.0": {
    cs: [
      "Když se něco nepovede uložit, aplikace to řekne česky, vrátí změnu zpět a nabídne „Zkusit znovu“.",
      "Co v projektu nesmíte, je zašedlé a řekne proč — už to neselže až po kliknutí.",
      "Dozvíte se, když vám někdo změní termín nebo zadání úkolu, úkol smaže, dokončí práci, kterou jste zadali, přesune nebo zruší schůzku, nebo vám změní přístup k projektu.",
      "Oznámení jsou psaná jako věty a kliknutí otevře přímo úkol, ne jen projekt. E-mail o změně přijde po deseti minutách s konečným stavem.",
      "Nástěnka v Úkolech ukazuje i úkoly bez termínu.",
    ],
    en: [
      "When something fails to save, the app says so in your language, puts the change back and offers \"Try again\".",
      "What you may not do in a project is greyed and says why — it no longer fails after the click.",
      "You are told when somebody changes the deadline or the brief of your task, deletes it, finishes work you assigned, moves or cancels a meeting, or changes your access to a project.",
      "Notifications read like sentences and a click opens the task itself, not just the project. The e-mail about a change comes ten minutes later with the final state.",
      "The board in Tasks shows tasks without a deadline too.",
    ],
  },
  "v1.7.1": {
    cs: [
      "Zpět po přetažení kroku v mapě vrátí jen jeho pozici — už nesmaže název nebo popis, který jste napsali předtím.",
      "Když dva lidé upravují různé kroky téže mapy, jejich změny se spojí. Okno o střetu přijde jen u téhož kroku, vyjmenuje sporné kroky a „Ponechat moje změny“ přepíše jen je.",
      "Žádost o jiný termín už nezmizí, když v témže okně ještě něco uložíte.",
      "Časová osa v Úkolech má pruhy zase v řadě s názvy; dvojklik už nezaloží dva kroky ani dva nápady; šablona z rozběhnutého projektu drží rozestupy termínů.",
      "PDF mapy je mnohonásobně menší a první načtení aplikace lehčí (písma se stahují jen jednou).",
    ],
    en: [
      "Undo after dragging a step in the map returns just its position — it no longer wipes the name or description you wrote before.",
      "When two people edit different steps of the same map, their changes are merged. The conflict window comes only for the same step, names the steps in question, and \"Keep my changes\" overwrites just those.",
      "A request for a different deadline no longer disappears when you save something else in the same window.",
      "The timeline in Tasks has its bars level with the names again; a double click no longer creates two steps or two ideas; a template from a running project keeps the spacing of deadlines.",
      "The map PDF is many times smaller and the first load of the app is lighter (fonts are downloaded only once).",
    ],
  },
  "v1.7.0": {
    cs: [
      "Nahoře vedle Asistenta je nové tlačítko Dokumenty — poznámky, e-maily a souhrny otevře jedním klikem, i když je asistent zavřený.",
      "Dokumenty jdou filtrovat podle projektu. V mapě projektu se rovnou ukážou jen jeho dokumenty, křížkem se vrátíte ke všem. Dokumenty bez projektu máte pod seznamem na jeden klik.",
      "Tlačítko pro nový projekt je kratší („+ Nový“) a horní lišta se na telefonu vejde celá.",
    ],
    en: [
      "A new Documents button sits at the top next to the Assistant — it opens your notes, emails and summaries in one click, even with the assistant closed.",
      "Documents can be filtered by project. Inside a project's map you see just its documents straight away; the cross takes you back to all of them. Documents without a project are one click away under the list.",
      "The new project button is shorter (\"+ New\") and the top bar fits on a phone.",
    ],
  },
  "v1.6.3": {
    cs: [
      "Když asistentovi při plánování nového projektu rovnou napíšete „řeším to já“, kroky s termínem dostanete hned a druhá otázka na řešitele už nepřijde.",
      "Asistent už netvrdí „řešitelem jste vy“, když žádný krok řešitele nedostal (třeba u plánu bez termínů) — napíše, jak to v mapě opravdu je.",
      "Návrh projektu i doplňující otázky přijdou napoprvé, i když se modelu v odpovědi zatoulá závorka — bez čekání na nový pokus.",
    ],
    en: [
      "When you plan a new project and tell the assistant right away \"I'll handle it\", you get the steps with a deadline straight away and no second question about the assignee.",
      "The assistant no longer says you are the assignee when no step got one (for example a plan without deadlines) — it says how things really are in the map.",
      "The project proposal and the follow-up questions arrive on the first try even when the model adds a stray bracket — no waiting for another attempt.",
    ],
  },
  "v1.6.2": {
    cs: [
      "Tlačítko zpět (na myši, Alt+←, na telefonu i v aplikaci pro Windows) zavře, co je otevřené, a už nevyhodí z aplikace na přihlášení.",
      "Ve hře Tréninku mozku vede zpět nejdřív na seznam her, další zpět zónu zavře. Zpět zavře i akvárium, zvětšený obrázek a každé okno — potvrzovací okno bere zpět jako Zrušit.",
      "Akvárium zamčené PINem zůstane zamčené, ať mačkáte zpět kolikrát chcete.",
      "Na telefonu zpět zavře Kancelář, rychlé přidání úkolu nebo okno dne v kalendáři a pak sbalí asistenta.",
      "Přihlášení ani odhlášení už v historii prohlížeče nenechává přihlašovací stránku.",
    ],
    en: [
      "Back (the mouse button, Alt+←, the phone's back and the Windows app) closes what is open and no longer throws you out of the app to the sign-in page.",
      "In a Brain training game back first returns to the list of games, the next back closes the zone. Back also closes relax, an enlarged image and any dialog — a confirmation takes back as Cancel.",
      "Relax locked with a PIN stays locked however many times you press back.",
      "On a phone back closes the Office, the quick add form or the day window of the calendar, then folds the assistant away.",
      "Signing in or out no longer leaves the sign-in page in the browser history.",
    ],
  },
  "v1.6.1": {
    cs: [
      "Opakované šablony dohánějí: když projekt ve svůj den nevznikl (aplikace neběžela nebo byla zamčená), založí se dodatečně.",
      "Chyba načtení už nevypadá jako prázdno: projekt, přehled pravidel i zvonek řeknou „nepodařilo se načíst“ a nabídnou Zkusit znovu.",
      "Veřejně sdílený projekt otevře i přihlášený kolega bez sdílení.",
      "Text, který se nevejde do přání nebo na snímek prezentace, končí třemi tečkami a panel na to upozorní. Faktura už nemá na poslední straně prázdnou hlavičku tabulky.",
      "Kreslení spuštěná ve stejnou chvíli už nepřečerpají týdenní kvótu kreditů.",
    ],
    en: [
      "Recurring templates catch up: a project that was not created on its day (the app was down or locked) is created afterwards.",
      "A loading error no longer looks like an empty list: a project, the rules overview and the bell say \"could not be loaded\" and offer Try again.",
      "A publicly shared project opens for a signed-in colleague who has no share.",
      "Text that does not fit a greeting card or a slide ends with an ellipsis and the panel says so. An invoice no longer has an empty table header on its last page.",
      "Drawings started at the same moment can no longer overdraw the weekly credit quota.",
    ],
  },
  "v1.6.0": {
    cs: [
      "Asistent zvládne zadání o více krocích najednou: třeba „udělej z projektu fáze, klienty dej do první a až dám hotovo, ať se posunou dál“ připraví jako jednu sadu karet a Provést vše je provede po sobě.",
      "Karta pravidla je obyčejná věta, která říká, co se stane. Pravidlo, které mapa už má, vám asistent znovu nenabídne.",
      "Tlačítko s rámečkem srovná i mapu, která ještě nikdy zarovnaná nebyla, a také kanban desku — sloupce do jedné řady.",
      "Pod horními lištami je jemná barevná linka a lišty mají tři úrovně, takže se v aplikaci lépe orientujete.",
      "Na telefonu jde druhý řádek lišty mapy schovat šipkou vpravo (výchozí je schovaný) a trénink mozku ukáže hry hned pod hrou dne.",
    ],
    en: [
      "The assistant handles a request in several steps at once: \"turn the project into stages, put the clients in the first and when I mark one done, move it on\" becomes one set of cards and Do all runs them in order.",
      "A rule card is a plain sentence saying what will happen. A rule the map already has is not offered again.",
      "The frame button also aligns a map that was never aligned, and a kanban board — the columns in one row.",
      "A thin coloured line under the top bars and three levels of bars make it easier to find your way around.",
      "On a phone the second row of the map bar folds away with the arrow on the right (folded by default), and brain training shows the games right under the game of the day.",
    ],
  },
  "v1.5.0": {
    cs: [
      "Při mazání člena týmu jde jeho otevřené kroky rovnou předat někomu jinému. Kroky po člověku, který v týmu už není, poznáte podle výrazné červené značky „bývalý člen“.",
      "Zpět vrátí i úpravu kroku (název, řešitel, termín, stav) a funguje zkratka Ctrl+Z.",
      "Potvrzení a hlášení už nejsou okna prohlížeče, ale okna aplikace — stejná na webu, v telefonu i v desktopové aplikaci.",
      "Zapomenuté stopky, které se samy zastavily po 12 hodinách, jdou opravit tlačítkem Opravit konec: zadáte, kdy jste doopravdy skončili.",
    ],
    en: [
      "When you delete a team member, their open steps can be handed over to somebody else right away. Steps left with a person who is no longer in the team show a red \"former member\" badge.",
      "Undo now takes back an edit of a step (title, owner, deadline, status), and the Ctrl+Z shortcut works.",
      "Confirmations and notices are no longer browser windows but dialogs of the app — the same on the web, on the phone and in the desktop app.",
      "A forgotten timer that stopped itself after 12 hours can be corrected with Correct the end: enter when you really finished.",
    ],
  },
  "v1.4.0": {
    cs: [
      "K sedmi hrám v Tréninku mozku přibyly čtyři: Bludiště (švihem prstu nebo šipkami), Posloupnost (zopakujte rostoucí řadu barev a tónů), Přesmyčky (slova z přeházených písmen, podle úrovně 5, 6 nebo 7 písmen) a Co chybí (devět obrázků, pak osm — který zmizel?).",
      "Místo celé sady je každý den jedna hra dne. Dohraná hra dne prodlouží sérii, každá další hra je bonus a řádek Tento týden ukazuje, kolik různých her jste od pondělí zahráli — všech jedenáct je splněný týden.",
      "Slova ve hrách se neopakují, dokud neprojdete celý seznam, a bludiště začíná pokaždé v jiném rohu.",
      "Po spuštění aplikace se otevře jen asistent, akvárium je o klepnutí dál (🐟 v hlavičce panelu).",
      "Okno „Připoj svého AI agenta“ hned říká, že kdo agenta nemá, ho klidně zavře — velkým tlačítkem Zavřít.",
    ],
    en: [
      "Brain training gets four more games: Maze (swipe or use the arrow keys), Sequence (repeat a growing sequence of colours and tones), Anagrams (words from shuffled letters, 5, 6 or 7 letters by level) and What's missing (nine pictures, then eight — which one is gone?).",
      "Instead of a whole set there is one game of the day. Finishing it keeps your streak, every other game is a bonus, and the This week row shows how many different games you played since Monday — all eleven make a complete week.",
      "Words in the games don't repeat until you have gone through the whole list, and the maze starts in a different corner every time.",
      "On app start only the assistant opens; the aquarium is one tap away (🐟 in the panel header).",
      "The \"Connect your AI agent\" window says right away that anyone without an agent can just close it — with a big Close button.",
    ],
  },
  "v1.3.0": {
    cs: [
      "Nová zóna Trénink mozku: mozek 🧠 v hlavičce asistenta (nebo slovo „hlavolam“ v chatu) otevře denní sadu sedmi her — hledání min, pexeso, slovo na 5 písmen, rychlé počty, barvy, sudoku a hodiny. Každá cvičí jinou schopnost.",
      "Výsledky, série dnů a nejlepší časy se ukládají k vašemu účtu a vidíte je jen vy — žádný žebříček, nic v organizaci. Najdete je i v exportu „Stáhnout všechna moje data“.",
      "Každá hra má tlačítko „Jak hrát“ s pravidly pro úplného začátečníka; nápověda v sudoku nejdřív vysvětlí, kam které číslo patří a proč, a až na druhé stisknutí ho doplní.",
      "Na telefonu zóna vyplní obrazovku pod hlavičkou asistenta, hry se ovládají prstem (vlaječka u min dlouhým stiskem); tréninkem i relaxem se přepíná jedním klepnutím.",
    ],
    en: [
      "New Brain training zone: the 🧠 brain in the assistant's header (or the word \"puzzle\" in the chat) opens a daily set of seven games — minesweeper, pairs, five-letter word, quick arithmetic, colours, sudoku and clock. Each trains a different skill.",
      "Results, your day streak and best times are stored with your account and only you can see them — no leaderboard, nothing in the organisation. They are part of \"Download all my data\" too.",
      "Every game has a \"How to play\" button with rules written for a first-time player; the sudoku hint first explains which digit belongs where and why, and fills it in only on the second press.",
      "On a phone the zone fills the screen under the assistant's header bar, the games are played by touch (hold a square to flag a mine); one tap switches between training and relax.",
    ],
  },
  "v1.2.0": {
    cs: [
      "Práce se neztrácí potichu: když se uložení mapy nepovede, uvidíte to i s důvodem a aplikace to zkusí znovu. „Vrátit zpět“ bere zpět jeden krok, ne celou mapu.",
      "Domů, Úkoly, archiv i výběry projektů ukazují všechny projekty, ne jen ty naposledy změněné. Když se seznam nenačte, aplikace to řekne a nabídne „Zkusit znovu“.",
      "Smazání člena odstraní jen jeho soukromé věci: sdílené projekty se předají dál a přílohy, odpracovaný čas a týmové šablony zůstávají. Dialog předem vypíše, co zmizí a co zůstane.",
      "Sdílení pro adresu, která ještě nemá účet, se potvrzuje odkazem z pozvánky. Pozvánky, které čekaly už před aktualizací, prosím pošlete z dialogu Sdílet znovu.",
      "Výpadek připojení nebo restart serveru vás už neodhlásí.",
    ],
    en: [
      "Work is not lost silently: when saving a map fails, you see it with the reason and the app tries again. Undo takes back one step, not the whole map.",
      "Home, Tasks, the archive and the project pickers show all projects, not only the most recently changed ones. When a list fails to load, the app says so and offers \"Try again\".",
      "Deleting a member removes only their private things: shared projects are handed over, and attachments, tracked time and team templates stay. The dialog lists in advance what goes and what stays.",
      "A share for an address that has no account yet is confirmed through the link in the invitation. Please re-send invitations that were already waiting before the update from the Share dialog.",
      "A lost connection or a server restart no longer signs you out.",
    ],
  },
  "v1.1.1": {
    cs: [
      "Při zakládání nového projektu se asistent zeptá, jestli budete řešitelem kroků, rovnou v první kartě otázek — o jedno klikání méně.",
      "Když odpovíte „já“, asistent vás jako řešitele zapíše správně a už se znovu neptá.",
      "Návod Telefon v nápovědě popisuje, že v telefonu máte celou aplikaci i zjednodušené zobrazení.",
    ],
    en: [
      "When you start a new project, the assistant asks whether you'll own the steps right in the first question card — one click less.",
      "When you answer \"me\", the assistant records you as the owner correctly and doesn't ask again.",
      "The Phone guide in the help now says you get the full app on a phone as well as the simplified view.",
    ],
  },
  "v1.1.0": {
    cs: [
      "Asistenta jde přesunout doleva: tlačítko ⇄ v hlavičce, nebo hlavičku chyťte a přetáhněte k druhému okraji. Kancelář, akvárko i velký náhled se pak otevírají napravo od něj.",
      "Rozhovory najdete přímo v panelu pod ☰ — po dnech, s hledáním a velkým tlačítkem Nový rozhovor.",
      "Zavřený asistent je jen malý robot nahoře v levé liště; při práci se točí a tečkou dá vědět, když dopíše odpověď nebo na vás čeká otázka.",
      "„Otevřít vedle“ u prezentace nebo přání v chatu otevře rovnou i velký náhled.",
    ],
    en: [
      "You can move the assistant to the left: the ⇄ button in the header, or grab the header and drag it to the other edge. Office, the aquarium and the large preview then open to its right.",
      "Your conversations are right in the panel under ☰ — by day, with search and a big New conversation button.",
      "The closed assistant is just a small robot at the top of the left rail; it spins while working and shows a dot when a reply is done or a question is waiting for you.",
      "\"Open beside\" on a presentation or card in the chat opens the large preview right away.",
    ],
  },
  "v1.0.1": {
    cs: [
      "„Připomeň mi zítra v 8 zavolat do banky“ asistent zapíše jako událost v kalendáři s připomínkou, i když nepatří k žádnému projektu.",
      "Opakovanou událost („každé pondělí v 9 porada“) asistent rozepíše do kalendáře na jednotlivé dny; když neřeknete, do kdy, obvykle se zeptá.",
      "Na vlastním serveru s klíčem OpenAI asistent funguje i s uvažujícími modely (třeba gpt-5.6-luna) bez nastavování navíc a kreslení má výchozí model gpt-image-1-mini. Návod je v dokumentaci pod Vlastní klíč OpenAI.",
    ],
    en: [
      "\"Remind me tomorrow at 8 to call the bank\" becomes a calendar event with a reminder, even when it belongs to no project.",
      "A recurring event (\"every Monday at 9 a meeting\") is written into the calendar day by day; when you don't say until when, the assistant usually asks.",
      "On your own server with an OpenAI key the assistant works with reasoning models too (e.g. gpt-5.6-luna) without extra settings, and drawing defaults to gpt-image-1-mini. The guide is in the docs under Your own OpenAI key.",
    ],
  },
  "v1.0.0": {
    cs: [
      "killBottleneck je open source pod licencí MIT: stáhnete, upravíte, provozujete i pro druhé — autorům zůstává jen jméno a logo.",
      "Beta skončila. v1.0.0 je první stabilní vydání; aktualizace se od teď nabízí každému, kdo ji nemá vypnutou.",
      "Záložní jazyk aplikace je angličtina (nepřihlášeným rozhoduje jazyk prohlížeče). Stávající účty bez nastaveného jazyka dostaly češtinu, takže se vám nic nemění.",
      "Soubory pro vlastní server (docker-compose.yml, .env.example) jsou komentované anglicky; dokumentace zůstává česky i anglicky.",
      "Šest oprav chování z analýzy funkcí: „Smazat výběr“ už nic neztratí, rychlý zápis v lite nabízí jen zapisovatelné projekty, archivovat smí jen vlastník, před smazáním účtu jde převzít jeho projekty a agent přes MCP umí přejmenovat projekt (update_map).",
    ],
    en: [
      "killBottleneck is open source under the MIT license: download it, modify it, run it for others too — only the name and the logo stay with the authors.",
      "The beta is over. v1.0.0 is the first stable release; from now on the update is offered to everyone who has not turned the check off.",
      "The app's fallback language is English (for visitors the browser language decides). Existing accounts without a language set were given Czech, so nothing changes for you.",
      "The self-hosting files (docker-compose.yml, .env.example) are commented in English; the documentation stays in both Czech and English.",
      "Six behaviour fixes from the feature analysis: \"Delete selection\" no longer loses anything, quick add in lite offers only writable projects, only the owner can archive, projects can be taken over before an account is deleted, and an agent over MCP can rename a project (update_map).",
    ],
  },
  "v0.101-beta": {
    cs: [
      "Licence třetích stran najdete přímo v aplikaci: dialog O aplikaci odkazuje na seznam, který jede s každou instancí.",
      "Šablony Business Model Canvas a Lean Canvas uvádějí autory rámce a bloky popisují vlastními slovy.",
      "Písma pro PDF (faktury, Kancelář) se jmenují KB Sans a KB Serif — na vzhledu dokumentů se nic nemění.",
    ],
    en: [
      "Third-party licenses are available right in the app: the About dialog links to the list that ships with every instance.",
      "The Business Model Canvas and Lean Canvas templates credit the framework authors and describe the blocks in our own words.",
      "The PDF fonts (invoices, Office) are now called KB Sans and KB Serif — documents look exactly the same.",
    ],
  },
  "v0.100.1-beta": {
    cs: [
      "Obrázky od asistenta mohou mít vlastní týdenní počet a nečerpat AI kredity asistenta; když je počet vyčerpaný, aplikace řekne, že další obrázky půjdou od pondělí.",
    ],
    en: [
      "Pictures from the assistant can have their own weekly count and no longer use the assistant's AI credits; once the count is used up, the app says more pictures are possible from Monday.",
    ],
  },
  "v0.100-beta": {
    cs: [
      "Asistent umí kreslit: napište „nakresli ilustraci…“ nebo „udělej banner do e-mailu…“ a pod odpovědí se objeví obrázek ke stažení nebo k nakreslení znovu.",
      "V Kanceláři přibyla záložka Obrázky: Nový obrázek bez rozhovoru (sedm stylů, výchozí Malba), prohlížeč a připíchnutí natrvalo; nepoužité obrázky se po 90 dnech samy uklidí.",
      "Prezentace, přání, pozvánky i plakáty z Kanceláře dostanou obrázek samy a Stránky asistenta umí až tři ilustrace.",
      "Denní sumář může chodit i e-mailem, s obrázkem dne v záhlaví — zapnete si ho v Notifikacích.",
      "Na vlastním serveru připojíte svou službu obrázků přes OpenAI Images API (KB_IMAGE_PROVIDER=openai); bez nastavení se kreslení vůbec neukáže.",
    ],
    en: [
      "The assistant can draw: write \"draw an illustration…\" or \"make an e-mail banner…\" and a picture appears under the reply, ready to download or redraw.",
      "Office has a new Pictures tab: New image without a chat (seven styles, Painting by default), a viewer and pinning forever; unused pictures are cleaned up after 90 days.",
      "Presentations, cards, invitations and posters from Office get a picture on their own, and assistant Pages can carry up to three illustrations.",
      "The daily summary can also come by e-mail, with the picture of the day as its header — turn it on in Notifications.",
      "On your own server, connect your picture service via the OpenAI Images API (KB_IMAGE_PROVIDER=openai); without it, drawing does not show up at all.",
    ],
  },
  "v0.99-beta": {
    cs: [
      "Kalendář „jen pro vybrané“ jde zase přidělit lidem — seznam členů ve Správě organizace byl od v0.83 vždy prázdný.",
      "Asistent přežije čtení velkých map: do rozhovoru se ukládá jen to, co model opravdu dostane, takže čtvrté přečtení mapy už rozhovor nezabije a vaše zpráva se neztratí.",
      "Čip „Dnes / Do týdne“ v Mém dni ukazuje stejné úkoly jako seznam po kliknutí; časová osa už nerozděluje 53. týden roku 2026 na dva.",
      "Záloha je konzistentní i za běhu instance a obnova vadný archiv odmítne — self-host: po aktualizaci jednou přestavte image (docker compose up -d --build).",
      "Události v archivovaném kalendáři už nejdou upravit ani smazat (stejně jako založit) — nejdřív kalendář odarchivujte.",
    ],
    en: [
      "Calendars \"for selected people only\" can be assigned again — the member list in Organization settings had been empty since v0.83.",
      "The assistant survives reading large maps: only what the model really receives is stored in the conversation, so the fourth read of a map no longer kills the chat and your message is not lost.",
      "The \"Today / This week\" chip in My Day shows the same tasks as the list after you click it; the timeline no longer splits week 53 of 2026 in two.",
      "Backups are consistent even while the instance runs, and restore refuses a damaged archive — self-hosters: rebuild the image once after updating (docker compose up -d --build).",
      "Events in an archived calendar can no longer be edited or deleted (just like creating them) — unarchive the calendar first.",
    ],
  },
  "v0.98-beta": {
    cs: [
      "Každý den jiný skin: v dialogu Vzhled zapnete přepínač a vestavěné skiny se střídají samy — na všech vašich zařízeních stejný, o půlnoci další. Světlý nebo tmavý režim zůstává podle vás. Jde to i v jednoduchém zobrazení a přes asistenta.",
      "Přehlednější Správa organizace: místo jedné dlouhé stránky šest oddílů s rozcestníkem — Lidé, Organizace a vzhled, Struktura a zástupci, Sdílené kalendáře, Předplatné a faktury (na vlastním serveru jen Faktury), AI. Mezi oddíly se dá přepínat i šipkami.",
      "Tabulka lidí má 7 sloupců místo 9; obnova hesla a smazání účtu jsou v menu ⋯ na konci řádku a na telefonu má každý člověk vlastní kartu. Nic neubylo a oprávnění se nemění.",
    ],
    en: [
      "A different skin every day: switch it on in the Appearance dialog and the built-in skins rotate on their own — the same one on all your devices, the next one at midnight. Light or dark mode stays your choice. Also in the simplified view and via the assistant.",
      "Clearer Organization settings: six tabs with a tab list instead of one long page — People, Organization and look, Structure and deputies, Shared calendars, Subscription and invoices (just Invoices on a self-hosted server), AI. The arrow keys switch tabs too.",
      "The people table has 7 columns instead of 9; password reset and account deletion sit in the ⋯ menu at the end of the row, and on a phone everyone gets a card. Nothing was removed and permissions are unchanged.",
    ],
  },
  "v0.97-beta": {
    cs: [
      "Bezpečnostní aktualizace: nová verze serverového jádra (PocketBase 0.39.11) opravuje veřejně známou chybu, kdy šel server shodit speciálně sestaveným požadavkem. Self-host: aktualizujte prosím co nejdřív.",
      "Přihlášení má brzdu: po 20 špatných pokusech za minutu ze stejné adresy server chvíli odmítá další — hádání hesla už nejde zkoušet donekonečna. Self-host za Caddy/nginx: nastavte KB_TRUSTED_PROXY_HEADER=X-Forwarded-For (viz návod HTTPS).",
      "Kontrola adresy vlastního AI serveru už nejde obelstít speciálně zapsanou adresou — ověřuje přesně to, kam se server připojí.",
      "U komentáře už po odeslání nejde přes API změnit autora ani mapu, jen text.",
      "Změna nebo reset hesla (i přes „Zapomenuté heslo“) zruší vaše API klíče a připojené AI agenty — klíč vydaný před změnou dál nefunguje, agenta připojíte znovu.",
    ],
    en: [
      "Security update: the server core (PocketBase 0.39.11) fixes a publicly known bug where a crafted request could crash the server. Self-hosters: please upgrade soon.",
      "Sign-in has a brake: after 20 wrong attempts within a minute from the same address the server refuses further ones for a moment — password guessing can no longer run forever. Self-host behind Caddy/nginx: set KB_TRUSTED_PROXY_HEADER=X-Forwarded-For (see the HTTPS guide).",
      "The own-AI-server address check can no longer be fooled by a specially formed address — it now checks exactly where the server will connect.",
      "After posting, a comment's author and map can no longer be changed through the API — only the text.",
      "Changing or resetting your password (also through “Forgotten password”) revokes your API keys and connected AI agents — a key issued before the change stops working, connect the agent again.",
    ],
  },
  "v0.96-beta": {
    cs: [
      "Kancelář v asistentovi: ikona kufříku otevře panel se záložkami Dokumenty, Stránky a PDF; tlačítko Nový nabídne prezentaci, přání, pozvánku, plakát, poděkování, e-mail, body k poradě, poznámku, souhrn nebo fakturu — vyplníte pár polí a asistent to připraví.",
      "Prezentace projektu ke stažení jako PowerPoint nebo PDF: asistent vezme fakta z mapy, osnovu můžete upravit a soubor stáhnout znovu; poznámky řečníka jsou v PowerPointu pod snímky.",
      "Přání, pozvánka, plakát a diplom jako PDF k tisku ze čtyř šablon — s barvou, logem organizace, vlastní fotkou a QR kódem na pozvánce.",
      "Každý dokument asistenta stáhnete jako PDF na hlavičkovém papíře nebo jako Word. Po shrnutí projektu asistent nabídne čip „Udělat z toho prezentaci“.",
    ],
    en: [
      "Office in the assistant: the briefcase icon opens a panel with the tabs Documents, Pages and PDF; the New button offers a presentation, greeting card, invitation, poster, thank-you, e-mail, meeting points, note, summary or invoice — fill in a few fields and the assistant prepares it.",
      "A project presentation to download as PowerPoint or PDF: the assistant takes the facts from the map, you can edit the outline and download again; speaker notes sit under the slides in PowerPoint.",
      "Greeting card, invitation, poster and certificate as a printable PDF from four templates — with your colour, the organization logo, your own photo and a QR code on the invitation.",
      "Every assistant document downloads as a PDF on a letterhead or as Word. After a project summary the assistant offers the chip \"Turn this into a presentation\".",
    ],
  },
  "v0.95-beta": {
    cs: [
      "Vyfoťte rozpis přednášek, přiložte PDF nebo vložte e-mail s pozvánkou — asistent dá všechny termíny na jednu kartu a po potvrzení je zapíše do kalendáře.",
      "Opakování jako „každé úterý do ledna“ asistent rozepíše na jednotlivé dny, prázdniny vynechá a termíny, které už v kalendáři máte, znovu nezaloží.",
      "Po zápisu nabídne založit i projekt s přípravou — přihláška, platba, vybavení — s termíny z pozvánky.",
      "Události mají nově místo konání; vidíte ho v kalendáři, v Můj den i v připomínce. Sérii z jedné pozvánky smažete naráz.",
    ],
    en: [
      "Take a photo of a lecture schedule, attach a PDF or paste an invitation e-mail — the assistant puts every date on one card and adds them to your calendar once you confirm.",
      "Repetition like \"every Tuesday until January\" is expanded into single days, holidays are left out and dates already in your calendar are not added twice.",
      "Afterwards it offers to create a project for the preparation — sign-up, payment, equipment — with the deadlines from the invitation.",
      "Events now have a place; you see it in the calendar, in My day and in the reminder. A whole series from one invitation can be deleted at once.",
    ],
  },
  "v0.94-beta": {
    cs: [
      "Dva styly projektu: při zakládání vyberete 🎯 Projekt (chci něco dokončit) nebo 🔁 Proces (chci, aby něco běželo — kroky se opakují, nic se „nedokončuje“). Styl jde kdykoliv přepnout v menu ⋮.",
      "Proces místo „% hotovo“ ukazuje zdraví běhu: kolik kroků je včas, kolik po termínu a kdy proběhl naposledy — na vrcholu mapy, v přehledu i v Organizaci.",
      "Bohatší opakování: vybrané dny v týdnu (třeba út a čt), den v měsíci, každý 2. týden… V procesu se při opakování obnoví i podkroky, takže kontrolní seznam „každé pondělí“ začíná znovu.",
      "Na titulce přepínač Vše · Projekty · Procesy a v Úkolech je proces poznat (🔁 Proces, krok procesu, rytmus kroku).",
      "Asistent rozumí procesům: „ať se Inventura opakuje každý pátek“ nastaví rytmus, „změň to na projekt“ přepne styl.",
    ],
    en: [
      "Two map styles: when creating one, pick 🎯 Project (finish something) or 🔁 Process (keep something running — steps repeat, nothing gets \"finished\"). The style can be switched any time in the ⋮ menu.",
      "Instead of \"% done\", a process shows its run health: how many steps are on time, how many overdue and when it last ran — on the map's apex, in the overview and in Organization.",
      "Richer recurrence: chosen weekdays (e.g. Tue and Thu), a day of the month, every 2nd week… In a process a repeating step also resets its sub-steps, so a \"every Monday\" checklist starts over.",
      "The home page has an All · Projects · Processes switch, and Tasks show which items belong to a process (🔁 Process, process step, the step's rhythm).",
      "The assistant knows processes: \"make Stock check repeat every Friday\" sets the rhythm, \"change it to a project\" switches the style.",
    ],
  },
  "v0.93-beta": {
    cs: [
      "Faktury pro kohokoli na světě: v údajích dodavatele zvolíte zemi a aplikace předvyplní měnu, daň, názvy identifikátorů (IČO/DIČ, EIN, Company No.) i podobu platebních údajů — vše jde přepsat.",
      "Fakturujete v libovolné měně: klient může mít svoji (německý klient EUR), faktura taky („fakturu v dolarech“); částky mají symbol (1 600,00 €, $1,600.00) a součty v seznamu jsou po měnách.",
      "QR platba podle měny: koruny český QR jako dosud, eura evropský SEPA QR kód (čtou ho banky v Německu, Rakousku, na Slovensku…), jiné měny jen platební údaje.",
      "Mimo Česko a Slovensko se bankovní údaje zadávají volně (routing + account, sort code…) a daň je obecná (VAT, sales tax, GST) — daňové předpisy své země si hlídáte sami. Česká faktura vypadá přesně jako dřív.",
    ],
    en: [
      "Invoices for anyone in the world: pick the country in your supplier details and the app presets the currency, tax, ID labels (IČO/DIČ, EIN, Company No.) and the payment block — everything can be changed.",
      "Invoice in any currency: a client may have their own (EUR for a German client), and so may an invoice (\"invoice in dollars\"); amounts carry a symbol ($1,600.00, €1,600.00) and list totals are per currency.",
      "QR payment by currency: CZK keeps the Czech QR code, EUR gets a European SEPA QR code (read by banks in Germany, Austria, Slovakia…), other currencies print the payment details only.",
      "Outside the Czech Republic and Slovakia the bank details are free text (routing + account, sort code…) and the tax is generic (VAT, sales tax, GST) — the tax rules of your country are yours to follow. A Czech invoice looks exactly as before.",
    ],
  },
  "v0.92-beta": {
    cs: [
      "Údržbové vydání pro hostovanou službu — pro vlastní server bez změn.",
    ],
    en: [
      "Maintenance release for the hosted service — nothing changes for self-hosted servers.",
    ],
  },
  "v0.91-beta": {
    cs: [
      "Opraveno rolování: Projekty, Úkoly, Kalendář i ostatní stránky jdou zase posouvat kolečkem myši a posuvníkem — od v0.90 to nešlo a položky dole byly nedostupné.",
      "Horní lišta se zvonečkem a panáčkem drží nahoře jako ukotvený řádek v tabulce a obsah pod ní se posouvá.",
      "Okna z nabídky panáčka (Můj účet, Vzhled…) stránku pod sebou znehybní jen po dobu, kdy jsou otevřená.",
    ],
    en: [
      "Scrolling fixed: Projects, Tasks, Calendar and all other pages scroll again with the mouse wheel and the scrollbar — since v0.90 they did not, and items further down were out of reach.",
      "The top bar with the bell and your avatar stays at the top like a frozen header row, and the content below it scrolls.",
      "Windows from the avatar menu (My account, Appearance…) freeze the page behind them only while they are open.",
    ],
  },
  "v0.90-beta": {
    cs: [
      "Horní lišta se zvonečkem a vaším panáčkem zůstává nahoře všude — při rolování Projektů a Úkolů, ve Správě organizace i s otevřeným asistentem.",
      "Asistent, akvárium vedle chatu, Dokumenty, zásobník nápadů a stopky začínají pod lištou, takže notifikace a nabídka účtu jsou pořád po ruce.",
      "Okna z nabídky panáčka (Můj účet, Vzhled, Pozvat, Odpracovaný čas…) se otevírají pod lištou — zvoneček jde otevřít, aniž by se okno zavřelo; klik do ztmaveného pozadí ho zavře.",
      "Lišta jede od kraje ke kraji jako v mapě, panáček je vpravo na stejném místě na každé stránce.",
    ],
    en: [
      "The top bar with the bell and your avatar stays at the top everywhere — while scrolling Projects and Tasks, in Organization settings and with the assistant open.",
      "The assistant, the aquarium next to the chat, Documents, the idea buffer and the time log start below the bar, so notifications and your account menu are always within reach.",
      "Windows from the avatar menu (My account, Appearance, Invite, Time worked…) open below the bar — you can open notifications without closing the window; a click on the dark background closes it.",
      "The bar runs from edge to edge like in the map, with the avatar at the right on every page.",
    ],
  },
  "v0.89-beta": {
    cs: [
      "V cloudu můžete asistenta přepnout na vlastní model: ve Správě organizace → Vlastní model nebo API klíč zadáte adresu OpenAI-kompatibilního API (třeba váš počítač s grafickou kartou za tunelem, nebo poskytovatel podle vaší volby), název modelu a klíč.",
      "Tahy na vlastním modelu se do týdenní kvóty nepočítají — výkon je váš. Fotky a hlasovky zůstávají na naší AI.",
      "Klíč nikdy neopustí server: ukládá se šifrovaně a odchází jen na adresu, pro kterou jste ho zadali.",
      "Když vlastní model neodpovídá, asistent to řekne rovnou — nic se potichu nepřepíná.",
    ],
    en: [
      "In the cloud you can switch the assistant to your own model: in Organization settings → Own model or API key enter the address of an OpenAI-compatible API (say your PC with a graphics card behind a tunnel, or a provider of your choice), the model name and a key.",
      "Turns on your own model do not count towards the weekly quota — the compute is yours. Photos and voice notes stay on our AI.",
      "The key never leaves the server: it is stored encrypted and only ever goes to the address you entered it for.",
      "When the own model does not respond, the assistant says so right away — nothing switches over silently.",
    ],
  },
  "v0.88-beta": {
    cs: [
      "Asistent vám napíše stránku: prezentaci pro vedení, přehled pro tým, shrnutí pro zákazníka, časovou osu nebo report — tlačítko Nová stránka nabídne šablony, vyberete projekt a vzhled; zadání složí aplikace.",
      "Stránka má rovnou grafiku (karty s čísly, pruhy postupu, Ganttův graf, semafor, ikonky) nakreslenou z faktů projektu a vzniká před očima po částech: osnova, vzhled, jednotlivé části.",
      "Nasdílíte ji tajným odkazem komukoli i bez účtu, vybraným lidem z organizace jako u projektu, nebo celému týmu; změny říkáte asistentovi („přidej slajd s riziky“), předchozí verze zůstává k vrácení, stránku jde stáhnout jako jeden soubor.",
      "Stránku umí nahrát i připojený AI agent přes MCP; každá stránka běží v odděleném sandboxu, k vašim datům ani přihlášení se nedostane.",
      "Aplikace se otevře s asistentem a akváriem vedle něj (jednou za kartu prohlížeče), křížek na zavření je i přímo ve scéně; „Moje mapa“ zmizela z horní lišty, najdete ji v Mém dni.",
    ],
    en: [
      "The assistant writes you a page: a presentation for management, a team overview, a customer summary, a timeline or a status report — the New page button offers templates, you pick the project and the look; the app composes the brief.",
      "The page comes with visuals (stat cards, progress bars, a Gantt chart, a traffic light, icons) drawn from the project facts and grows in front of you section by section: outline, look, each section.",
      "Share it by a secret link with anyone, no account needed, with chosen people from your organization as with a project, or with the whole team; changes go through the assistant (\"add a slide with the risks\"), the previous version stays restorable, the page downloads as a single file.",
      "A connected AI agent can upload a page through MCP too; every page runs in an isolated sandbox and cannot reach your data or sign-in.",
      "The app opens with the assistant and the aquarium beside it (once per browser tab) and every scene has its own Close button; \"My map\" left the top bar, find it in My day.",
    ],
  },
  "v0.87-beta": {
    cs: [
      "Kdo se 3, 7, 14 nebo 30 dní nepřihlásí, dostane e-mail: co na něj čeká, co je po termínu, co brzdí ostatní a tři nejmenší kroky na dnešek. Přihlášením počítadlo začíná znovu.",
      "V Nastavení notifikací je přepínač „Návratové e-maily“; odhlásit se jde i odkazem v každém takovém e-mailu.",
      "Předmět každého e-mailu začíná názvem vaší organizace a stejný název je v hlavičce zprávy pod logem, ať zprávu poznáte na první pohled.",
      "Upozornění na přihlášení k účtu z nového zařízení chodí ve vašem jazyce, říká kdy a odkud, a tlačítko vede na změnu hesla.",
    ],
    en: [
      "Whoever has not signed in for 3, 7, 14 or 30 days gets an e-mail: what is waiting, what is overdue, what is holding up others, and three smallest steps for today. Signing in resets the count.",
      "Notification settings have a \"Come-back e-mails\" switch; you can also unsubscribe with the link in every such e-mail.",
      "Every e-mail subject starts with your organization's name and the same name heads the message under the logo, so you recognize it at a glance.",
      "The alert about a sign-in to your account from a new device arrives in your language, says when and from where, and its button leads to a password change.",
    ],
  },
  "v0.86-beta": {
    cs: [
      "Asistent vystaví fakturu klientovi: „vystav fakturu na Karla za konzultaci 2 h po 800“ — karta ukáže položky a součet, po potvrzení máte PDF s QR platbou na kartě i v Dokumentech → Faktury.",
      "Klienti z adresáře mají fakturační údaje (adresa, IČO, DIČ, e-mail); asistent je založí i z fotky vizitky a na kartě ukáže přesně to, co uloží.",
      "Údaje dodavatele jsou společné pro organizaci (Správa organizace) a každý si může v Můj účet nastavit vlastní — pak fakturuje na ně a má vlastní číselnou řadu.",
      "V Dokumentech → Faktury filtrujete po měsících vystavení a stáhnete všechny faktury měsíce jedním ZIPem pro účetní.",
      "Asistent na otázku, jak se něco v aplikaci dělá, už to neprovede sám, jen vysvětlí a nabídne.",
    ],
    en: [
      "The assistant issues invoices to clients: \"issue an invoice to Karel for 2 hours of consulting at 800\" — the card shows the items and total, and after confirming you get a PDF with a QR payment code on the card and in Documents → Invoices.",
      "Clients in the address book have billing details (address, company ID, VAT ID, e-mail); the assistant creates them even from a business-card photo and the card shows exactly what will be saved.",
      "Supplier details are shared by the organization (Organization settings) and everyone can set their own under My account — their invoices then carry those and get their own number series.",
      "In Documents → Invoices you filter by month issued and download all invoices of a month as one ZIP for your accountant.",
      "When you ask how something is done in the app, the assistant no longer does it by itself — it explains and offers.",
    ],
  },
  "v0.85-beta": {
    cs: [
      "Asistent zůstane vidět, i když AI zrovna neběží: historie rozhovorů, Dokumenty a relax fungují dál a pruh nahoře řekne, co se děje.",
      "Když AI neodpovídá, pruh nabídne Zkusit znovu — asistent naskočí sám, jakmile se AI vrátí, nic nemusíte obnovovat.",
      "Na instalaci bez připojené AI je asistent vidět taky; správce má v pruhu tlačítko Připojit AI, které vede rovnou do nastavení AI.",
      "Při výběru vzhledu je okolí okna ztmavené jen lehce, takže změnu vzhledu vidíte hned za oknem.",
      "Dokumenty se otevřou nad relaxem a odkazy z karet asistenta relax ukončí, takže nic nezůstane schované pod akváriem.",
    ],
    en: [
      "The assistant stays visible even when the AI is not running: chat history, Documents and relax keep working and a bar at the top says what is going on.",
      "When the AI does not respond, the bar offers Try again — the assistant comes back by itself as soon as the AI does, no reload needed.",
      "On an installation without connected AI the assistant is visible too; admins get a Connect AI button in the bar that leads straight to the AI settings.",
      "While picking a look, the area around the window is only slightly dimmed, so you see the new look right behind it.",
      "Documents open above relax and links from the assistant's cards end relax, so nothing stays hidden under the aquarium.",
    ],
  },
  "v0.84-beta": {
    cs: [
      "Karta asistenta před potvrzením kreslí cestu: odkud nápad nebo krok bere, do kterého projektu a pod který krok ho dává — nový řádek je zvýrazněný.",
      "Asistent dává krokům a projektům ikonky sám; řekněte „doplň ikonky všude“ a navrhne je pro celý projekt v jedné kartě.",
      "Odpověď asistenta je členěná: část začínající návěštím (Hotové, Hoří, Doporučení…) je blok s ikonou a barevným proužkem, odrážky jsou odsazené.",
      "V Úkolech mají podkroky před názvem značku └ a terčík před každým krokem zmizel — zůstává jen vlastní ikonka kroku.",
      "Odkaz „Ukázat v mapě“ je i na konci odpovědi, když za hotovou kartou následuje další text.",
    ],
    en: [
      "Before you confirm, the assistant's card draws the path: where the idea or step comes from, which project it goes to and under which step — the new row is highlighted.",
      "The assistant gives steps and projects icons by itself; say \"add icons everywhere\" and it proposes them for the whole project in one card.",
      "The assistant's answers are structured: a part starting with a label (Done, On fire, Recommendation…) becomes a block with an icon and a coloured edge, bullets are indented.",
      "In Tasks, sub-steps carry a └ mark in front of the name and the target circle before every step is gone — only the step's own icon remains.",
      "The \"Show in map\" link also appears at the end of the answer when more text follows the completed card.",
    ],
  },
  "v0.83-beta": {
    cs: [
      "Kalendář má vlastní stránku a položku Kalendář v hlavní nabídce — už není schovaný v Úkolech.",
      "Sdílené kalendáře týmu: firemní akce, zasedací místnost (rezervace se nepřekrývají, nabídne se nejbližší volný čas) a nepřítomnosti s pruhem „Kdo je pryč“ — Firemní a Nepřítomnosti máte rovnou, zasedačku založí správce jedním kliknutím, za lidi se neplatí.",
      "Dovolenou zapíšete na celé dny od–do (správce i za kolegu); schvalování je volitelné a výchozí vypnuté — kdo ho zapne, může si nechat žádost posoudit asistentem se sumářem a doporučením.",
      "Asistentovi stačí věta: „zarezervuj zasedačku zítra v 10“, „Jana má příští týden dovolenou“, „kdo bude příští týden pryč?“.",
      "Zjednodušené zobrazení na telefonu má kalendář na týden: události, rezervace a kdo chybí.",
    ],
    en: [
      "The calendar has its own page and a Calendar item in the main navigation — no longer hidden inside Tasks.",
      "Shared team calendars: company events, a meeting room (bookings never overlap, the next free slot is offered) and time off with a \"Who is away\" band — Company and Time off are there from the start, an administrator adds a meeting room with one click, never per user.",
      "Time off is entered for whole days from–to (an admin also for a colleague); approval is optional and off by default — whoever switches it on can have the assistant review a request with a summary and a recommendation.",
      "One sentence to the assistant is enough: \"book the meeting room tomorrow at 10\", \"Jane is off next week\", \"who is away next week?\".",
      "The simplified phone view has a calendar for the week: events, bookings and who is away.",
    ],
  },
  "v0.82-beta": {
    cs: [
      "Relax v asistentovi: rybička v hlavičce panelu nebo slovo „relax“ pustí klidné akvárium, včelí úl nebo mraveniště — vedle chatu místo mapy, nebo přes celou obrazovku.",
      "Odpočet je na vás: 5, 15 nebo 30 minut na klik, „+5“ prodlouží; po doběhnutí jemně cinkne a nabídne Zpět k práci, Ještě 5 min nebo Relaxovat dál.",
      "Obrazovku jde zamknout čtyřmístným PINem a odejít od počítače; zámek vydrží i obnovení stránky.",
      "Asistent pauzu sám nabídne, když píšete o únavě nebo pracujete 50 minut v kuse; ráno se při prvním otevření asistenta rybičky pustí samy.",
      "Na telefonu je scéna nad chatem, na ležato vedle něj; scény jsou i anglicky.",
    ],
    en: [
      "Relax in the assistant: the fish button in the panel header or the word \"relax\" starts a calm aquarium, beehive or ant colony — next to the chat instead of the map, or full screen.",
      "The countdown is up to you: 5, 15 or 30 minutes with one click, \"+5\" extends it; when it ends a soft chime offers Back to work, 5 more min or Keep relaxing.",
      "Lock the screen with a 4-digit PIN and step away; the lock survives a page reload.",
      "The assistant offers a break itself when you write that you are tired or work 50 minutes straight; in the morning the fish start by themselves the first time you open the assistant.",
      "On a phone the scene sits above the chat, in landscape next to it; the scenes are in English too.",
    ],
  },
  "v0.81-beta": {
    cs: [
      "Nová aplikace killBottleneck pro Windows: vlastní okno, upozornění Windows i se zavřeným oknem a počet nepřečtených u hodin. Ke stažení na github.com/tengolabs/killbottleneck-desktop.",
      "Krátký výpadek serveru vás už neodhlásí — přihlášení se smaže jen tehdy, když ho server opravdu odmítne.",
      "Po nasazení nové verze se otevřená stránka sama obnoví, místo aby hlásila chybu při načítání.",
      "Nápověda asistenta vychází z opravené dokumentace.",
    ],
    en: [
      "New killBottleneck for Windows app: its own window, Windows notifications even with the window closed, and the unread count by the clock. Download it from github.com/tengolabs/killbottleneck-desktop.",
      "A short server outage no longer signs you out — your sign-in is cleared only when the server actually rejects it.",
      "After a new version is deployed, an open page reloads itself instead of failing to load.",
      "The assistant's help is based on the corrected documentation.",
    ],
  },
  "v0.80-beta": {
    cs: [
      "Sdílíte projekt s někým, kdo tu ještě nemá účet a sám se zaregistrovat nemůže? Dialog Sdílet se zeptá: Pozvat do organizace a sdílet (účet vznikne hned, pozvánka odejde e-mailem), nebo jen zapnout veřejný odkaz k nahlédnutí.",
      "Kdo zvát do organizace nesmí, nasdílí projekt na adresu jako dřív — správci dostanou do zvonečku žádost s připravenou pozvánkou a účet založí jedním kliknutím.",
      "Pozvánka e-mailem už neříká „odpovězte na tento e-mail“, ale komu vznikla žádost a co bude dál.",
      "Upozornění na novou verzi přijde jen u skutečného vydání, ne u průběžných sestavení.",
    ],
    en: [
      "Sharing a project with someone who has no account here yet and cannot sign up on their own? The Share dialog asks: Invite to the organization and share (the account is created right away and the invitation goes out by e-mail), or just turn on the public link for a look.",
      "Those who may not invite to the organization share the project with the address as before — the administrators get a request in the bell with a prepared invitation and create the account with one click.",
      "The e-mail invitation no longer says \"reply to this e-mail\" but who received the request and what happens next.",
      "The new-version notice now arrives only for a real release, not for interim builds.",
    ],
  },
  "v0.79-beta": {
    cs: [
      "Připojte si AI agenta jedním řádkem: po přihlášení (a kdykoli v menu pod jménem → Připojit AI agenta) zkopírujete větu do Claude Code, Codexu nebo Cursoru, agent si killBottleneck nastaví sám a vy se jen přihlásíte v prohlížeči — žádné heslo ani klíč se do agenta nevkládá.",
      "Pak s agentem stavíte mapy rozhovorem: „udělej mapu z tohohle zápisu z porady“, „co mám po termínu?“.",
      "Každá instance má svůj návod pro agenty na adrese /agent-setup.md — funguje pro cloud i pro instanci u vás.",
      "Přihlášení agenta (OAuth) opraveno pro instance u vás a pro editory Cursor a VS Code.",
    ],
    en: [
      "Connect your AI agent with one line: after signing in (and any time under your name → Connect AI agent) copy a sentence into Claude Code, Codex or Cursor, the agent sets killBottleneck up by itself and you only sign in in the browser — no password or key ever goes into the agent.",
      "Then you build maps by talking to the agent: \"make a map out of these meeting notes\", \"what is overdue?\".",
      "Every instance serves its own guide for agents at /agent-setup.md — works for the cloud and for an instance of your own.",
      "Agent sign-in (OAuth) fixed for self-hosted instances and for the Cursor and VS Code editors.",
    ],
  },
  "v0.78-beta": {
    cs: [
      "Asistent umí od třetí zprávy rozhovoru předat slovo druhému, místnímu modelu (zapíná správce instance) — první odpověď zůstává rychlá z cloudu.",
      "Koncepty e-mailů, dopisů a bodů k hovoru píše vždy první model; když je druhý model zaneprázdněný nebo selže, odpoví první model ve stejném tahu.",
      "Druhý model se po každé odpovědi předehřívá, takže další odpověď přijde dřív.",
    ],
    en: [
      "From the third message of a conversation the assistant can hand over to a second, local model (enabled by the instance admin) — the first reply stays fast from the cloud.",
      "Drafts of e-mails, letters and talking points are always written by the primary model; when the second model is busy or fails, the primary model answers within the same turn.",
      "The second model is pre-warmed after every reply, so the next answer arrives sooner.",
    ],
  },
  "v0.77-beta": {
    cs: [
      "V mapě je vlevo nová ikona ☑ „Úkoly tohoto projektu“: otevře seznam úkolů jen tohoto projektu — na telefonu se už nemusí hledat v nabídce ⋮.",
      "Nad seznamem úkolů svítí pruh „Úkoly projektu: název“ s tlačítkem Zpět do mapy; šipka vlevo v hlavičce vede také zpátky do mapy, křížek vrátí seznam na všechny projekty.",
      "Zúžení na projekt se drží v adrese, takže po obnovení stránky nebo ze sdíleného odkazu zůstane seznam na stejném projektu.",
    ],
    en: [
      "The map has a new ☑ \"Tasks of this project\" icon on the left: it opens the task list for this project only — no more digging through the ⋮ menu on the phone.",
      "Above the task list a \"Project tasks: name\" strip shows a Back to map button; the arrow at the top left also returns to the map, and the × widens the list to all projects again.",
      "The project filter is kept in the address, so a page reload or a shared link stays on the same project.",
    ],
  },
  "v0.76-beta": {
    cs: [
      "Při čekání na odpověď asistent říká, co právě dělá: „Přečteno: mapa projektu „Dílna“ · Přemýšlím…“, „Čtu: Můj den…“ nebo „Připravuji návrh k potvrzení…“ — místo pouhého kolečka.",
      "Asistent odpovídá i na otázky, jak se co v aplikaci dělá: „Jak se přepíná tmavý motiv?“, „Kde najdu zásobník nápadů?“, „Jak pozvu kolegu?“ — nahlédne do návodů na webu, odpoví s přesnými názvy tlačítek a pod odpovědí nabídne odkazy Víc v návodu.",
      "Hledání v asistentovi rozumí tvarům slov („fakturami“ najde Fakturu), řadí výsledky podle shody a prohledá i vaše Dokumenty (koncepty, zápisy z porad).",
      "„Jaká jsou rizika v projektu X?“ — asistent vypíše kroky po termínu, kroky, které blokují ostatní, a kroky, co se nehýbou, a tlačítkem Zvýraznit v mapě je na chvíli obarví přímo v mapě.",
      "Pravidla umí novou akci „nabídni asistenta“: po splnění cíle nebo v pátek odpoledne přijde upozornění, jehož odkaz rovnou otevře Po schůzce, Týdenní revizi nebo jinou poradu — nic se nespustí, dokud nekliknete.",
    ],
    en: [
      "While you wait, the assistant says what it is doing: \"Read: project map „Workshop“ · Thinking…\", \"Reading: My day…\" or \"Preparing a proposal to confirm…\" — instead of a bare spinner.",
      "The assistant now answers how-to questions about the app: \"How do I switch to the dark theme?\", \"Where do I find the idea stash?\", \"How do I invite a colleague?\" — it looks them up in the online guide, answers with the exact button names and offers More in the guide links under the reply.",
      "The assistant's search understands word forms (\"invoices\" finds Invoice), ranks results by fit and covers your Documents too (drafts, meeting notes).",
      "\"What are the risks in project X?\" — the assistant lists overdue steps, steps blocking others and steps that have not moved, and the Highlight in the map button colours them in the map for a while.",
      "Rules have a new action \"offer the assistant\": when a goal is done or on Friday afternoon you get a notification whose link opens After the meeting, the Weekly review or another briefing — nothing runs until you click.",
    ],
  },
  "v0.75-beta": {
    cs: [
      "Týdenní kvóta asistenta se počítá ve skutečných tazích: jedna běžná zpráva ≈ 1 tah, takže se do stejné kvóty vejde zhruba dvakrát víc zpráv než dřív.",
      "Po potvrzení jednoduché karty (přidání, úprava, přesun nebo smazání kroku, sdílení, vzhled) odpoví aplikace hned „Hotovo.“ a nabídne „Co dál?“ — bez čekání na model.",
      "Asistent posílá modelu méně dat (kratší pokyny, pokyny k nástrojům jen když je potřebuje, zkrácená starší historie) — odpovědi jsou rychlejší a levnější, umí pořád totéž.",
      "Karta připomínky ke kroku vede do kalendáře, ne do mapy.",
    ],
    en: [
      "The weekly assistant quota is counted in real turns: one ordinary message ≈ 1 turn, so roughly twice as many messages fit into the same quota as before.",
      "After confirming a simple card (adding, editing, moving or deleting a step, sharing, the look) the app replies \"Done.\" right away and offers \"What next?\" — no waiting for the model.",
      "The assistant sends the model less data (shorter instructions, tool guidance only when needed, trimmed older history) — replies are faster and cheaper, the abilities stay the same.",
      "The reminder card on a step now links to the calendar, not the map.",
    ],
  },
  "v0.74-beta": {
    cs: [
      "Asistent je i ve zjednodušeném zobrazení pro telefon: tlačítko Asistent nahoře otevře chat přes celou obrazovku, rozhovor pokračuje stejný jako na počítači a panel se stahuje až po klepnutí, takže načtení zůstává rychlé.",
      "Cesta do celé aplikace je nově i nahoře v hlavičce (tlačítko „Celá aplikace“), ne jen pod seznamem.",
      "„Přepnout na plnou verzi“ se jmenuje „Otevřít celou aplikaci“ — nejde o placenou verzi, jen o přepnutí zobrazení; slovo „verze“ zmizelo i z nápovědy a karet asistenta.",
    ],
    en: [
      "The assistant is also in the simplified phone view: the Assistant button at the top opens the chat full-screen, the conversation continues from the computer, and the panel downloads only after the tap, so loading stays fast.",
      "The way to the full app is now at the top of the header too (the \"Full app\" button), not only below the list.",
      "\"Switch to the full version\" is now \"Open the full app\" — it is not a paid edition, just a view switch; the word \"version\" is gone from the hints and the assistant's cards as well.",
    ],
  },
  "v0.73-beta": {
    cs: [
      "Sdílet mapu: kolegu vyberete ze seznamu členů organizace (nabízí jen ty, kdo mapu ještě nemají), nebo dál napíšete e-mail — v editoru i na úvodní stránce.",
      "Asistent: změnu jazyka, režimu e-mailů a vypnutí e-mailů či všech upozornění nejdřív potvrdíte na kartě; po potvrzení má karta Vrátit a vrácené nastavení už se samo znovu nezapne.",
      "Asistent: potvrzení karty proběhne jen jednou i ze dvou oken, přesunutý krok má hranu jako z editoru a stejnojmenný krok pod jinou zakázkou už přidat jde.",
      "Správa organizace: volby Účel instance mají zpět české a anglické texty místo syrových klíčů.",
    ],
    en: [
      "Share map: pick a colleague from the list of the organization's members (only those who do not have the map yet are offered) or keep typing an e-mail — in the editor and on the home page.",
      "Assistant: changing the language, the e-mail mode and turning e-mails or all notifications off is confirmed on a card first; after confirmation the card has Revert and a reverted setting never switches itself back on.",
      "Assistant: confirming a card runs once even from two windows, a moved step gets an edge like the editor's, and a step with the same title under another order can be added again.",
      "Organization admin: the Instance purpose options have their Czech and English texts back instead of raw keys.",
    ],
  },
  "v0.72-beta": {
    cs: [
      "Asistent umí nastavení aplikace: „Přepni mě na angličtinu“, „Vypni mi e-maily k termínům“, „Zamkni zarovnání na kompakt“ — provede hned a na kartě nechá Vrátit; „Jaké mám nastavení?“ vypíše všechno najednou.",
      "Správce vyřídí přes asistenta i Správu organizace: pozvání člena, role a zástupce, název a účel firmy, nastavení AI, kvótu AI kreditů, výchozí vzhled instance, fakturační údaje, registr AI agentů i organizační strukturu — vždy přes kartu Ano, provést a jen s právy, která má.",
      "Hesla, API klíče, klíč poskytovatele AI, mazání účtů a reset hesla kolegy asistent schválně nemění — poradí, kde to v menu najdete. Dočasné heslo pozvánky bez e-mailu se ukáže jednou na kartě a do rozhovoru se neukládá.",
      "Událost v kalendáři asistent i upraví nebo zruší: „Připomeň mi zubaře hodinu předem“, „Posuň zubaře na půl čtvrté“, „Zruš zubaře“ — dřív uměl událost jen založit. Klik na jeho vlastní nabídku (čip) provede rovnou, bez další otázky.",
      "Asistent dává nový krok POD krok, jehož je podmínkou („než objednáme, musíme změřit“ → Změřit pod Objednat), a krok se stejným názvem už nepřidá podruhé.",
      "Asistent pokrývá i zbytek nabídek aplikace: komentář ke kroku, stopky práce, přesun kroku pod jiný, úprava nápadu, vrácení a smazání dokumentu, smazání kroku, archivace, obnova, přejmenování a smazání projektu, veřejný odkaz, úprava a smazání pravidla a šablony pravidel, zrušení připomínky ke kroku, žádost o jiný termín u cizí práce a její zamítnutí, všechna upozornění jako přečtená, hlášení chyby vývojářům — vždy přes kartu a jen s právy, která máte.",
      "Sdílení projektu přes asistenta: „Přidej Petra do projektu Kuchyň“, „Odeber Karlovi přístup“, „Dej celému týmu projekt k úpravám“, „Kdo vidí projekt Kuchyň?“ — stejná pravidla jako dialog Sdílet (sdílí vlastník nebo spolusprávce). Když asistent na něco nástroj nemá, řekne to hned a nevyptává se napřed.",
    ],
    en: [
      "The assistant handles app settings: \"Switch me to English\", \"Turn off deadline e-mails\", \"Lock the alignment to compact\" — applied right away with Revert on the card; \"What are my settings?\" lists everything at once.",
      "Administrators manage the organization through the assistant too: inviting a member, roles and deputies, organization name and purpose, AI settings, the AI credit quota, the default skin of the instance, billing details, the AI agent registry and the org structure — always through a Yes, do it card and only with the permissions they have.",
      "Passwords, API keys, the AI provider token, deleting accounts and resetting a colleague's password are deliberately left out — the assistant tells you where to find them. The temporary password of an invitation without e-mail is shown once on the card and is not stored in the conversation.",
      "The assistant now changes or cancels a calendar event too: \"Remind me an hour before the dentist\", \"Move the dentist to 3:30\", \"Cancel the dentist\" — before it could only create one. Clicking one of its own suggestion chips acts right away, without another question.",
      "The assistant puts a new step UNDER the step it is a condition of (\"before we order we must measure\" → Measure under Order), and no longer adds a step with the same title twice.",
      "The assistant now covers the rest of the app's menus too: a comment on a step, the work timer, moving a step under another, editing an idea, reverting and deleting a document, deleting a step, archiving, restoring, renaming and deleting a project, the public link, changing and deleting rules and rule templates, removing a step reminder, asking for a different deadline on someone else's work and declining it, marking all notifications read, reporting a bug to the developers — always through a card and only with the permissions you have.",
      "Project sharing through the assistant: \"Add Petr to the Kitchen project\", \"Remove Karel's access\", \"Give the whole team edit access\", \"Who sees the Kitchen project?\" — same rules as the Share dialog (the owner or a co-manager shares). When the assistant has no tool for something, it says so right away instead of asking first.",
    ],
  },
  "v0.71-beta": {
    cs: [
      "Mapa na telefonu je odemčená: uzly posunete prstem a propojíte tažením z konektoru, i když se strom větví do šířky. Posun se uloží a na počítači sedí pořadí i pozice. Zámek zůstává jako ruční volba.",
      "AI kredity: podíl správců je rezerva, ne strop. Správci mohou čerpat celou týdenní kvótu organizace; jejich rezervu jim ostatní členové nevyčerpají. Karta ve Správě organizace to říká rovnou a hláška při vyčerpání rozlišuje kvótu organizace a strop členů.",
      "Čeština zůstává češtinou: stránka prohlížeči hlásí správný jazyk hned od začátku, takže už nenabízí „překlad“ české aplikace do češtiny (výhled místo vzhledu, tím místo týmu).",
    ],
    en: [
      "The map on a phone is unlocked: move nodes with a finger and connect them by dragging from a connector, even when the tree branches sideways. The move is saved and the order and positions match on a computer. The lock stays as a manual option.",
      "AI credits: the administrators' share is a reserve, not a cap. Administrators may use the whole weekly quota of the organization; their reserve cannot be used up by other members. The card in Organization admin says so directly and the message when the quota runs out distinguishes the organization's quota from the members' cap.",
      "Your language stays your language: the page tells the browser the right language from the first byte, so the browser no longer offers to \"translate\" the app into the language it is already in.",
    ],
  },
  "v0.70-beta": {
    cs: [
      "Každý projekt má své pořadové číslo (#12): přiděluje ho server, nemění se a po smazání se nepoužije znovu. Najdete ho v dashboardu projektu, po najetí myší na název mapy a v Archivu; nese ho i API, MCP a export.",
      "Asistent hledá napříč všemi projekty včetně archivovaných: „Kde jsme řešili fakturu za pletivo?“, „Co bylo loni s veletrhem?“ nebo prostě „Otevři #12“ — najde projekt podle čísla, názvu i podle jednotlivých kroků a archivovaný projekt umí otevřít a přečíst.",
      "Archiv má hledací políčko — podle názvu nebo čísla projektu; odznak # u archivovaného projektu nově znamená číslo projektu (pořadí v řadě zůstává v názvu).",
    ],
    en: [
      "Every project has its sequential number (#12): the server assigns it, it never changes and is never reused after a deletion. You find it in the project dashboard, when hovering over the map title and in the Archive; the API, MCP and the export carry it too.",
      "The assistant searches across all projects, archived ones included: \"Where did we deal with the fencing invoice?\", \"What was last year's trade fair about?\" or simply \"Open #12\" — it finds a project by number, title or by its individual steps and can open and read an archived project.",
      "The Archive has a search box — by title or project number; the # badge on an archived project now means the project number (the position in a series stays in the title).",
    ],
  },
  "v0.69-beta": {
    cs: [
      "Lišta mapy drží na místě: Zarovnat, Uspořádat a Čitelnost jsou nabídky s pevným popiskem — klik otevře seznam možností a tlačítka už nemění šířku ani neposkakují při ukládání.",
      "Kostička srovná mapu podle všeho, co máte nastavené (styl Zarovnat a Uspořádat), a oddálí ji — jde to vzít Zpět. Zámek stylu najdete dole v nabídce Zarovnat.",
      "Na telefonu zůstávají obě řady lišty vždy nahoře — šipka zpět už neodjede pod adresní řádek prohlížeče.",
      "Na širokém monitoru asistent lištu neodsouvá, panel leží přes její pravý konec; klik mimo otevřenou nabídku už omylem nezaloží cíl.",
      "Úvodní dialog o účelu instance zase ukazuje popisky voleb.",
    ],
    en: [
      "The map toolbar stays put: Arrange, Sort and Readability are menus with a fixed label — a click opens the list of options and the buttons no longer change width or jump when the map saves.",
      "The frame button tidies the map by everything you have set (the Arrange style and Sort) and zooms out — Undo takes it back. The style lock is at the bottom of the Arrange menu.",
      "On a phone both toolbar rows always stay on screen — the back arrow no longer slides under the browser's address bar.",
      "On a wide monitor the assistant no longer pushes the toolbar, the panel lies over its right end; a click outside an open menu no longer creates a goal by accident.",
      "The first-run dialog about what the instance is for shows the option descriptions again.",
    ],
  },
  "v0.68-beta": {
    cs: [
      "Hlasovky v asistentovi: mikrofon vedle sponky — namluvíte, hlasovka hned odejde, přepis vidíte v bublině a asistent z něj navrhne změny ke schválení (nejvýš 5 minut; poslat jde i hotová nahrávka, třeba z WhatsAppu).",
      "AI pomocníci pod nočním plánováním: Roztřídit poznámky, Nový projekt s AI (pár otázek, podrobnost plánu a celý strom ke schválení — nahrazuje starý dialog Navrhnout s AI), Po schůzce, Týdenní revize, Příprava na schůzku a pro vedoucí Týmová porada.",
      "Průvodci začínají hned: první krok (výzvu, formulář, přehled týdne nebo týmu) skládá aplikace bez čekání na AI a v rozhovoru je vždy na co kliknout.",
      "Přepis hlasovky i fotky opravíte tužkou v bublině a asistent odpoví znovu; Enter v kartě otázek odešle odpověď a asistent umí na požádání smazat nápady ze zásobníku — vždy kartou se seznamem.",
      "Vlastní instalace s OpenAI: ranní porada a noční plánování už nekončí chybou 400, uvažující modely (GPT-5) jedou napoprvé a čtení obrázků zapnete v Administraci → AI.",
    ],
    en: [
      "Voice notes in the assistant: a microphone next to the paperclip — record, the note is sent right away, the transcript shows in the bubble and the assistant proposes changes for you to confirm (up to 5 minutes; a finished recording, e.g. from WhatsApp, works too).",
      "AI helpers below Evening planning: Sort my notes, New project with AI (a few questions, the level of detail and the whole tree to approve — replaces the old Suggest with AI dialog), After the meeting, Weekly review, Meeting prep and, for managers, Team meeting.",
      "Guided flows start instantly: the first step (the invitation, the form, the weekly or team overview) is composed by the app without waiting for the AI, and there is always something to click.",
      "Fix a voice-note or photo transcript with the pencil in its bubble and the assistant answers again; Enter in a question card sends your answer, and the assistant can delete ideas from the buffer on request — always through a card that lists them.",
      "Self-hosted with OpenAI: the morning briefing and evening planning no longer stop with HTTP 400, reasoning models (GPT-5) work on the first try and image reading can be switched on in Administration → AI.",
    ],
  },
  "v0.67-beta": {
    cs: [
      "Dokumenty vedle asistenta: e-maily, poznámky a sumáře, které asistent napíše, se samy uloží a na počítači otevřou v panelu vlevo od chatu — mapa zůstane vidět vedle.",
      "Dokument upravíte přímo v panelu nebo řeknete asistentovi „udělej to formálnější“; předchozí verzi jde vrátit, e-mail zkopírujete nebo otevřete v poště s vyplněným adresátem a předmětem.",
      "Dokument k projektu má odkaz na jeho mapu a ranní porada i noční plánování na konci nabídnou uložit zápis.",
      "Paměť asistenta najdete nahoře v Dokumentech a koncepty se už nepřipisují do poznámek projektu — ty drží jen krátké poznatky.",
    ],
    en: [
      "Documents next to the assistant: e-mails, notes and summaries the assistant writes are saved automatically and, on a computer, open in a panel to the left of the chat — the map stays visible beside it.",
      "Edit a document right in the panel or ask the assistant to \"make it more formal\"; the previous version can be restored, and an e-mail can be copied or opened in your mail app with recipient and subject filled in.",
      "A document that belongs to a project links to its map, and the morning briefing and evening planning offer to save their notes at the end.",
      "The assistant's memory now sits at the top of Documents, and drafts are no longer appended to project notes — those keep short facts only.",
    ],
  },
  "v0.66-beta": {
    cs: [
      "Noční plánování: nový rámeček v asistentovi pod ranní poradou — vložíte fotku poznámek z dneška a vypíšete, co vám zůstalo v hlavě; asistent to roztřídí a doporučí, co z toho bude (nový projekt, do projektu, zásobník na později), a zapíše až po vašem „Ano“.",
      "Ranní porada začíná stejnou výzvou na fotku a nápady, teprve potom přijde plán dne.",
      "Přepis fotky poznámek je chytřejší: nadpis seznamu bere jako název projektu, tlačítka aplikace na screenshotu vynechá a prázdné kolečko už neznamená hotovo.",
      "Kroky s termínem: na řešitele se asistent ptá rovnou v otázce k doporučení, ne až podruhé; závěrečná věta se v rozhovoru už neopakuje dvakrát.",
    ],
    en: [
      "Evening planning: a new box in the assistant below the morning briefing — paste a photo of today's notes and write down what is still on your mind; the assistant sorts it, recommends what to make of it (a new project, into a project, the buffer for later) and writes only after your \"Yes\".",
      "The morning briefing opens with the same photo-and-ideas invitation, the day's plan comes after.",
      "Reading a notes photo is smarter: a list heading becomes the project title, app buttons in a screenshot are skipped and an empty checkbox no longer means done.",
      "Steps with a deadline: the assistant asks about the assignee right in the recommendation question, not a second time; the closing sentence no longer repeats twice in the conversation.",
    ],
  },
  "v0.65-beta": {
    cs: [
      "Na telefonu se hlavička mapy vejde do dvou řad — nahoře zpět, přidat cíl, úzká hrdla, asistent, zvonek a menu, dole nástroje mapy — a stránka už neujíždí do strany.",
      "Asistent na telefonu: tlačítko je i nahoře v mapě (žluté jako Přidat), panel zmenšíte klepnutím na robota vlevo stejně jako šipkou vpravo a oznámení po provedené akci už tlačítka hlavičky nezakrývají.",
      "Když asistent navrhne víc změn naráz (třeba termín a řešitele na pěti krocích), je nad kartami „Provést vše“ — jedno klepnutí, jedna odpověď; jednotlivé Ano/Ne zůstávají.",
      "Ouško zásobníku nápadů na titulce a v úkolech už na telefonu neleží přes tlačítko Nový — drží se pod hlavičkou i s proužkem zkušební verze.",
    ],
    en: [
      "On the phone the map header fits in two rows — back, add goal, bottlenecks, assistant, bell and menu on top, map tools below — and the page no longer slides sideways.",
      "Assistant on the phone: there is a button at the top of the map too (highlighted like Add), the panel shrinks by tapping the robot on the left as well as the arrow on the right, and notifications after an action no longer cover the header buttons.",
      "When the assistant proposes several changes at once (say a date and an assignee on five steps), a \"Do all\" button sits above the cards — one tap, one reply; the individual Yes/No stay.",
      "The idea inbox tab on Home and Tasks no longer sits over the New button on the phone — it stays below the header, trial banner included.",
    ],
  },
  "v0.64-beta": {
    cs: [
      "Časová osa na Úkolech konečně ukazuje i úkoly navěšené na cíle a jejich podúkoly (od v0.57 kreslila jen cíle a úkoly bez cíle) — tabulka a kanban je měly, osa ne.",
      "Asistent: Enter během „Přemýšlím“ už nesmaže rozepsanou zprávu ani přílohu; ranní porada se pamatuje na účet (druhý člověk u téhož prohlížeče o ni nepřijde); běžný člen už v chybě „neodpověděl“ nevidí interní adresu AI brány.",
      "Tlačítko „S pomocí AI“ u zakládání projektu zmizelo — projekt s AI teď zakládá asistent v postranním panelu (stačí mu to říct). Návrh s AI, „Z textu“ a diktování najdete dál přes odkaz „Nebo nechte projekt navrhnout s AI…“ v dialogu Nový projekt; rozpad cíle hůlkou beze změny.",
      "Opravy z druhé revize kódu: správce založí účet přes API (dřív obecná chyba 400), notifikace o organizaci/resetu hesla ukazují název místo klíče, MCP přes HTTP hlásí správnou verzi, reasoning_effort se dostane i k Poradci a asistentovi.",
    ],
    en: [
      "The timeline on Tasks finally shows tasks attached to goals and their subtasks (since v0.57 it drew only goals and unattached tasks) — the table and kanban had them, the timeline did not.",
      "Assistant: Enter while it is thinking no longer discards your draft or attachment; the morning briefing is remembered per account (a second person on the same browser is not skipped); a member no longer sees the internal AI gateway address in a \"did not respond\" error.",
      "The \"With AI\" button next to New project is gone — the assistant in the side panel creates AI projects now (just ask it). Suggest with AI, \"From text\" and dictation remain behind the \"…or let AI draft the project\" link in the New project dialog; goal breakdown is unchanged.",
      "Fixes from the second code review: an admin can create a user via the API (a generic 400 before), organization/password-reset notifications show a name instead of a key, MCP over HTTP reports the real version, reasoning_effort reaches the Advisor and the assistant too.",
    ],
  },
  "v0.63-beta": {
    cs: [
      "V kalendáři jde přes + založit kromě úkolu i událost — schůzku, zubaře, telekonferenci — s časem, pozvanými kolegy a připomínkou; do projektů nepatří a nic v nich nemění.",
      "V detailu úkolu s termínem si nastavíte Připomenout mi termín (třeba den předem v 16:00) — připomínka je jen vaše, termín se jí nemění a když se termín posune, posune se s ním.",
      "Připomínky chodí v nastavený čas do zvonečku i e-mailem (e-mail je u nich zapnutý rovnou a přijde hned i v režimu denního souhrnu).",
      "Asistentovi stačí věta „zítra ve 14 zubař, připomeň půl hodiny předem, pozvi Janu“ nebo „připomeň mi nabídku den před termínem v 9“ — založí to po vašem potvrzení na kartě.",
    ],
    en: [
      "The calendar's + can now add an event next to a task — a meeting, the dentist, a video call — with a time, invited colleagues and a reminder; it belongs to no project and changes nothing there.",
      "In the detail of a task with a deadline you can set Remind me of the deadline (say, the day before at 16:00) — the reminder is yours only, it never moves the deadline and follows it when the deadline moves.",
      "Reminders arrive at the set time in the bell and by e-mail (e-mail is on for them from the start and is sent immediately even in daily-digest mode).",
      "One sentence is enough for the assistant — \"dentist tomorrow at 2, remind me half an hour before, invite Jane\" or \"remind me about the quote the day before the deadline at 9\" — it creates it after you confirm the card.",
    ],
  },
  "v0.62-beta": {
    cs: [
      "Práce s PDF v asistentovi (ikona dokumentu v hlavičce panelu): sloučit víc PDF v zadaném pořadí, rozdělit podle stran, vyjmout nebo odebrat strany — všechno běží ve vašem prohlížeči, soubor nikam neodchází a nic to nestojí.",
      "Opravy textu v hotovém PDF: „Opravit text s asistentem“ přečte text stran, vy řeknete co změnit (cena, jméno, datum, věta) a asistent navrhne opravy na kartě; po potvrzení prohlížeč PDF opraví, ukáže náhled a nabídne stažení. Další opravy se sčítají — stažený soubor má vždy všechny.",
      "Poctivě: oprava je přelepka vestavěným písmem, původní text v souboru zůstává pod ní; skeny bez textu a PDF se zákazem úprav opravit nejdou. Asistent dostane jen text stran, ne soubor.",
      "PDF jde do chatu přiložit i sponkou, Ctrl+V nebo přetažením, stejně jako obrázek; tah s PDF se do hodinového limitu počítá jako dva.",
    ],
    en: [
      "PDF tools in the assistant (document icon in the panel header): merge several PDFs in a chosen order, split by pages, extract or remove pages — all in your browser, the file never leaves your computer and it costs nothing.",
      "Text corrections in a finished PDF: “Correct text with the assistant” reads the page text, you say what to change (a price, a name, a date, a sentence) and the assistant proposes the corrections on a card; after confirmation the browser edits the PDF, shows a preview and offers the download. Further corrections add up — the downloaded file always has all of them.",
      "Honestly: the correction is an overlay in a built-in font, the original text stays in the file underneath; scans without text and PDFs with editing restrictions cannot be corrected. The assistant receives only the page text, never the file.",
      "A PDF can be attached to the chat with the paper-clip button, Ctrl+V or drag and drop, like an image; a turn with a PDF counts as two towards the hourly limit.",
    ],
  },
  "v0.61-beta": {
    cs: [
      "Nový AI asistent v panelu vpravo: vidí do vašich projektů, Můj den, zásobníku nápadů a pravidel, ptá se krátkými otázkami s připravenými odpověďmi a změny v projektech a pravidlech provede až po vašem potvrzení na kartě.",
      "Asistent založí projekt od nuly (název, cíl a prvních 5–8 kroků), rozepíše vybraný krok, nastaví nebo změní termín a vytvoří připomínku — vždy přes kartu k potvrzení; u kroků s termínem se zeptá, jestli je řešíte vy, ať je vidíte v Můj den.",
      "Do asistenta jde vložit obrázek (Ctrl+V, přetažení nebo tlačítko) — třeba fotku poznámek nebo e-mail — a z přepisu udělá nápady do zásobníku nebo nový projekt; samotný obrázek se neukládá.",
      "Ve Správě organizace je sekce AI kredity se spotřebou asistenta za organizaci i po lidech; v mapě je u úkolu vidět Plán — den, kdy ho chcete řešit; na Úkolech je Kalendář hned za Tabulkou.",
      "Sdílení projektu na adresu, která ještě nemá účet, jí teď pošle e-mailovou pozvánku s odkazem na registraci.",
    ],
    en: [
      "New AI assistant in a panel on the right: it sees your projects, My day, the idea buffer and rules, asks short questions with prepared answers and changes projects and rules only after you confirm it on a card.",
      "The assistant can start a project from scratch (title, goal and the first 5–8 steps), break down the selected step, set or change a deadline and create a reminder — always through a confirmation card; for steps with a deadline it asks whether you handle them, so they show up in My day.",
      "You can paste an image into the assistant (Ctrl+V, drag and drop or the button) — a photo of notes or an e-mail, say — and it turns the transcript into ideas in the buffer or a new project; the image itself is not stored.",
      "Organization admin has an AI credits section with assistant usage for the organization and per person; a task in the map shows its Plan — the day you want to work on it; on Tasks the Calendar now comes right after the Table.",
      "Sharing a project with an address that has no account yet now sends it an e-mail invitation with a registration link.",
    ],
  },
  "v0.61-beta-ai1": {
    cs: [
      "AI asistent umí založit nový projekt od nuly: řeknete, o co jde, a on navrhne název, cíl a prvních 5–8 kroků na jednu kartu k potvrzení — vlastníkem jste vždy vy.",
      "Když popíšete cíl nebo problém, asistent nabídne i „Poradit, jak na to“ a po založení projektu sám navrhne podklady (finanční rozvaha, dodavatelé, plán týdne).",
      "Ve Správě organizace je nová sekce AI kredity: spotřeba asistenta za organizaci i po lidech, týdenní kvóta a podíl pro správce a ostatní.",
      "V mapě je u úkolu vidět „Plán“ — den, kdy ho chcete řešit; asistent v editoru zná vybraný uzel, takže „rozepiš tenhle krok“ stačí.",
      "Zásobník nápadů se po zásahu asistenta obnoví sám a hlášky už nezakrývají políčko chatu.",
    ],
    en: [
      "The AI assistant can start a new project from scratch: say what it is about and it proposes the title, the goal and the first 5–8 steps on one confirmation card — you are always the owner.",
      "When you describe a goal or a problem, the assistant also offers “Advise me how to do it” and, after creating a project, proposes preparations itself (financial overview, suppliers, first-week plan).",
      "Organization admin has a new AI credits section: assistant usage for the organization and per person, a weekly quota and the split between administrators and other members.",
      "A task in the map shows its “Plan” — the day you want to work on it; in the editor the assistant knows the selected node, so “break this step down” is enough.",
      "The idea buffer refreshes itself after the assistant touches it, and notifications no longer cover the chat input.",
    ],
  },
  "v0.60.1-beta": {
    cs: [
      "Stránky Projekty, Šablony, Úkoly, Organizace a Archiv jsou na širokém monitoru širší — stejně jako kalendář — a horní lišta s nimi lícuje.",
    ],
    en: [
      "On a wide monitor the Projects, Templates, Tasks, Organization and Archive pages are wider — matching the calendar — and the top bar lines up with them.",
    ],
  },
  "v0.60-beta": {
    cs: [
      "Kalendář na stránce Úkoly je nový: Měsíc, Týden, Den a Agenda, postranní panel s mini kalendářem, filtr projektů a stavů a hledání — termíny cílů i úkolů na jednom místě.",
      "Termín přesunete tažením štítku na jiný den; aplikace se zeptá „Změnit termín z X na Y?“ a změnu jde jedním klikem z hlášky vrátit. Kdo termín měnit nesmí, pošle stejným tažením žádost zadavateli.",
      "Na telefonu se Měsíc vejde na displej (tečky podle stavu, klepnutí na den otevře jeho detail) a Týden je seznam dnů pod sebou.",
      "Panel Můj den ukazuje u cílů jejich ikonu, když je nastavená.",
    ],
    en: [
      "The calendar on the Tasks page is new: Month, Week, Day and Agenda views, a side panel with a mini calendar, project and status filters and search — goal and task deadlines in one place.",
      "Move a deadline by dragging its chip to another day; the app asks “Change the deadline from X to Y?” and the change can be undone with one click from the toast. Anyone not allowed to change it sends a request to the assigner with the same drag.",
      "On a phone the Month fits the screen (dots by status, tap a day for its detail) and the Week is a vertical list of days.",
      "The My day panel shows each goal's icon when one is set.",
    ],
  },
  "v0.59-beta": {
    cs: [
      "V mapě přibylo tlačítko Uspořádat: podcíle pod každým rodičem seřadíte podle termínu, plánu, řešitele nebo stavu — struktura zůstává, jde to vzít Zpět a Zarovnat pak pořadí drží.",
      "Tlačítko Úzká hrdla po zapnutí ukazuje „1 + 3“ — červeně skutečná hrdla, oranžově potenciální, které se právě rozsvítila na plátně.",
      "Nový vzhled Růže: růžová s vínovou, tmavý režim jako hluboké víno, a vlastní malůvka — růže z boku s trny a poupětem.",
    ],
    en: [
      "The map gains a Sort button: sort the sub-goals under each parent by deadline, plan, assignee or status — the structure stays, Undo works, and Arrange (align) keeps the order afterwards.",
      "The Bottlenecks button now reads “1 + 3” when switched on — real bottlenecks in red, potential ones (just lit up on the canvas) in orange.",
      "New Rose skin: rose pink with wine, a deep-wine dark mode, and its own drawing — a rose seen from the side with thorns and a bud.",
    ],
  },
  "v0.58-beta": {
    cs: [
      "Mapa nově ukazuje úzká hrdla: propadlý nebo dlouho stojící cíl, který drží další kroky, dostane červený odznak — a tlačítkem 🔥 si zvýrazníte i potenciální hrdla a kritickou cestu k těm skutečným.",
      "Na stránce Organizace přibyla sekce „Kde to nejvíc stojí“ s proklikem rovnou do mapy; pořadí sekcí teď vede Projekty podle % hotovo.",
      "Kdo je sám úzkým hrdlem, dozví se to první — jeho propadlý cíl nese v Můj den štítek „úzké hrdlo · drží N kroků“.",
      "Report jde nově uložit i jako PDF — světlé „k poslání“, nebo „v mém vzhledu“ včetně skinu a tmavého režimu.",
      "Tlačítko Zarovnat už viditelně funguje i na mapách s kategoriemi po dvou podcílech — styly Kompakt a Pásy se tam dřív tvářily úplně stejně.",
    ],
    en: [
      "The map now shows bottlenecks: an overdue or long-stalled goal that holds up other steps gets a red badge — and the 🔥 toggle highlights potential bottlenecks plus a critical path to the real ones.",
      "The Organization page gains a “Where it stalls most” section with a jump straight into the map; sections are now led by Projects by % done.",
      "Whoever is the bottleneck learns it first — their overdue goal carries a “bottleneck · holding N steps” tag in My day.",
      "Reports can now be saved as PDF — a light “to share” version, or “as I see it” with your skin and dark mode.",
      "The Align button now visibly works on maps whose categories have two sub-goals — Compact and Bands used to look identical there.",
    ],
  },
  "v0.57-beta": {
    cs: [
      "Na stránce Úkoly přibyl pohled „Časová osa“ — projekty a jejich cíle jako pruhy na ose s milníky, značkou Dnes a červeným zvýrazněním všeho po termínu.",
      "Osa umí tři měřítka (Dny, Týdny s čísly týdnů, Měsíce s kvartály), krokování −1/Dnes/+1, skok na projekt a tažení myší i prstem; na mobilu má úsporné rozložení.",
      "Filtr map v Úkolech už nenabízí „Bez mapy“ — každý úkol patří do projektu, volba vždy ukázala prázdný seznam.",
    ],
    en: [
      "The Tasks page gains a “Timeline” view — projects and their goals as bars on an axis with milestones, a Today marker and everything overdue highlighted in red.",
      "The timeline offers three scales (Days, Weeks with ISO numbers, Months with quarters), −1/Today/+1 stepping, a jump-to-project picker and drag-to-pan with mouse or touch; narrow screens get a compact layout.",
      "The map filter on Tasks no longer offers “No map” — every task belongs to a project, so the option only ever showed an empty list.",
    ],
  },
  "v0.56-beta": {
    cs: [
      "Stránka Úkoly u velkých organizací: načte se prvních 500 úkolů a tabulka poctivě řekne „Zobrazeno 500 z N“ s tlačítkem Načíst vše — dřív se úkoly nad strop tiše ztrácely ze seznamu.",
      "„Exportovat JSON (bez jmen)“ je nově i v menu editoru na užších oknech — anonymní export už nezávisí na šířce obrazovky.",
    ],
    en: [
      "The Tasks page in large organisations loads the first 500 tasks and honestly says “Showing 500 of N” with a Load-all button — tasks over the cap used to silently disappear from the list.",
      "“Export JSON (no names)” is now also in the editor menu on narrower windows — anonymous export no longer depends on screen width.",
    ],
  },
  "v0.55-beta": {
    cs: [
      "Odchod z mapy v nevhodnou chvíli (během pomalého ukládání) už nikdy neztratí poslední úpravu — editor počká, až uložení doběhne, a pošle i ji.",
      "Doúklid malých písmen v e-mailech: převedou se i razítka „kdo zadal“, držitelé pozic a zástupci uvnitř map; e-mail zůstane malými písmeny i po jeho změně v nastavení.",
      "Sdílení projektů je odolnější: překlepy a technické adresy externích kontaktů se do sdílení tiše nedostanou (zapíší se do provozního logu).",
      "Zpět v editoru funguje i po „Přidat cíl“; lišta a menu editoru jsou definované na jednom místě, takže se už nemohou rozejít.",
    ],
    en: [
      "Leaving a map at the wrong moment (during a slow save) never loses the last edit any more — the editor waits for the in-flight save and sends it too.",
      "Lowercase e-mail follow-up: “assigned by” stamps, position holders and deputies inside maps convert as well; an e-mail stays lowercase even after changing it in settings.",
      "Project sharing is more robust: typos and technical external-contact addresses are silently kept out of shares (logged operationally).",
      "Undo in the editor also works after “Add goal”; the editor toolbar and menu are defined in one place, so they can no longer drift apart.",
    ],
  },
  "v0.54-beta": {
    cs: [
      "Pomalá síť už nevyvolá falešné hlášení „mapa změněna z jiného místa“: editor svá uložení řadí za sebe a nikdy nezahodí, co jste dopsali během ukládání.",
      "Starší mapy po otevření neposílají zbytečné prázdné uložení při první změně zobrazení.",
      "Stránka Úkoly reaguje svižněji při psaní ve vyhledávání — stromy úkolů se přepočítávají, jen když se změní data, ne při každé klávese.",
    ],
    en: [
      "A slow network no longer triggers a false “map changed elsewhere” dialog: the editor queues its own saves and never drops what you typed while saving.",
      "Older maps no longer send a pointless empty save on the first view change after opening.",
      "The Tasks page feels snappier while typing in search — task trees recompute only when data changes, not on every keystroke.",
    ],
  },
  "v0.53-beta": {
    cs: [
      "E-maily účtů jsou malými písmeny: kdo se registroval jako Jan.Novak@…, konečně vidí projekty a úkoly, které mu kolegové nasdíleli malými písmeny — a přihlásí se s jakoukoliv velikostí písmen.",
      "Existující účty a všechny odkazy na ně (sdílení, řešitelé v mapách) se při aktualizaci převedou samy; případná „dvojčata“ lišící se jen velikostí písmen se nemění a vypíší do logu.",
      "Rychlé akce v Úkolech a Můj dni (přepnout stav, přidat do mapy, umístit nápad) si hlídají verzi mapy — souběžná změna kolegy se už nedá omylem přepsat.",
    ],
    en: [
      "Account e-mails are lowercase: whoever registered as Jan.Novak@… finally sees projects and tasks shared to the lowercase address — and can log in with any letter case.",
      "Existing accounts and all references to them (sharing, assignees in maps) convert automatically on update; “twins” differing only in case are left untouched and listed in the log.",
      "Quick actions in Tasks and My day (toggle status, add to map, place an idea) now check the map version — a colleague's concurrent change can no longer be overwritten by accident.",
    ],
  },
  "v0.52-beta": {
    cs: [
      "Ukládání mapy má hlídací metr: měříme, kolik požadavků editor pošle za typické sezení — a drží se to na třech.",
      "Pod kapotou: dokončený úklid editoru mapy (3 717 → 1 517 řádků) — ukládání a lišta jsou teď samostatné, přehledné díly; chování 1:1, ověřeno dvěma plnými prokliky a regresemi.",
    ],
    en: [
      "Map saving now has a watchdog metric: we measure how many requests the editor sends in a typical session — and it stays at three.",
      "Under the hood: the map editor clean-up is complete (3,717 → 1,517 lines) — saving and the toolbar are now separate, readable parts; behaviour 1:1, verified by two full click-tests and regressions.",
    ],
  },
  "v0.51-beta": {
    cs: [
      "AI asistenti a integrace přes API: neznámé pole už server tiše nezahodí — odmítne ho, vyjmenuje povolená a poradí náš ekvivalent (např. „priorita“ = plán planned_on).",
      "Plán „kdy to řeším“ jde nastavit i přes API a MCP — asistent naplánuje cíl na dnes a objeví se vám v Můj den; termín se kvůli tomu neposouvá.",
      "MCP balíček killbottleneck-mcp 0.51.0: stejná přísnost a planned_on i pro Claude Desktop a Claude Code.",
    ],
    en: [
      "AI assistants and API integrations: the server no longer silently drops an unknown field — it rejects it, lists the allowed ones and suggests our equivalent (e.g. “priority” = the planned_on plan).",
      "The “when I plan to work on it” plan can now be set via the API and MCP — an assistant plans a goal for today and it shows up in your My day; the deadline is not moved because of it.",
      "MCP package killbottleneck-mcp 0.51.0: the same strictness and planned_on for Claude Desktop and Claude Code.",
    ],
  },
  "v0.50-beta": {
    cs: [
      "Zpět v editoru po „Opravit strom“ už nezahodí uzly, které jste mezitím přidali — vrací se přesně poslední stav.",
      "Zarovnat a zámek zarovnání se v editoru přepočítávají jen, když se něco změní — lišta reaguje svižněji.",
      "Pod kapotou: editor mapy je rozdělený na menší díly (pravidla, AI, zásobník, Moje mapa, rozvržení) — základ pro další zrychlení; chování 1:1, ověřeno celým proklikem i plnou regresí.",
    ],
    en: [
      "Undo in the editor after “Repair tree” no longer discards nodes you added in the meantime — it returns exactly the last state.",
      "Align and the align lock in the editor recompute only when something changes — the toolbar feels snappier.",
      "Under the hood: the map editor is split into smaller parts (rules, AI, buffer, My map, layout) — groundwork for further speed-ups; behaviour 1:1, verified by the full click-test and regression.",
    ],
  },
  "v0.49-beta": {
    cs: [
      "Aplikace se ptá serveru na nastavení instance jednou místo šestkrát při každém otevření — načítání je lehčí, zvlášť na telefonu.",
      "Datum v názvu staženého CSV/Markdownu úkolů a exportu dat je teď váš místní den (dřív po 22:00 nesl soubor včerejšek).",
      "Rychlé zadání API klíče klávesou Enter během ukládání už nezaloží klíč dvakrát.",
      "Pod kapotou: dialogy, exporty a zakládání projektu sdílejí jeden základ; tabulka úkolů je rozdělená do menších dílů — příprava na další zrychlení.",
    ],
    en: [
      "The app asks the server for instance settings once instead of six times on every open — lighter loading, especially on the phone.",
      "The date in the file name of task CSV/Markdown and data exports is now your local day (after 22:00 the file used to carry yesterday's date).",
      "Pressing Enter on a new API key while it is being saved no longer creates the key twice.",
      "Under the hood: dialogs, exports and project creation share one foundation; the task table is split into smaller parts — groundwork for further speed-ups.",
    ],
  },
  "v0.48-beta": {
    cs: [
      "Řešitel, kterého přiřadíte v šabloně, dostane projekt jako spolupracovník — stejně z aplikace i z automatického zakládání (dřív z aplikace dostal plná práva editora).",
      "Připomínky obnovy předplatného a fakturace jsou připravené i na novou verzi Stripe API.",
      "Pod kapotou: testy mají společný základ (žádné kolize portů), regrese si sady najde sama, 40 systémových šablon má jeden zdroj místo šesti vrstev migrací.",
    ],
    en: [
      "A person assigned in a template gets the project as a collaborator — the same from the app and from automatic creation (before, the app granted full editor rights).",
      "Renewal reminders and invoicing are ready for the new Stripe API version.",
      "Under the hood: tests share one foundation (no port collisions), the regression finds suites on its own, and the 40 system templates have a single source instead of six migration layers.",
    ],
  },
  "v0.47-beta": {
    cs: [
      "Úprava mapy a okamžitý odchod (šipka Zpět, jiná mapa) se už neztratí — uloží se hned; a Zpět po Zarovnat se do mapy zapíše.",
      "Kdo má termínová upozornění jen e-mailem, nedostane je znovu po každém restartu serveru.",
      "AI asistent (MCP) po vypršení zkušebky dál vidí projekty a pravidla — jen nezapisuje; totéž výpis sdílení.",
      "Nahrání dat z exportu už neshodí celou dávku kvůli jedné obří mapě — přeskočí ji s důvodem a zbytek naimportuje.",
      "Můj den a export všech dat jsou u lidí s desítkami sdílených projektů výrazně rychlejší.",
    ],
    en: [
      "Editing a map and leaving right away (Back, another map) no longer loses the change — it saves immediately; Undo after Align is written to the map too.",
      "People who get deadline reminders by e-mail only no longer receive them again after every server restart.",
      "After the trial ends, AI assistants (MCP) still see projects and rules — they just cannot write; same for the sharing list.",
      "Uploading data from an export no longer fails the whole batch because of one huge map — it is skipped with a reason and the rest is imported.",
      "My day and the full data export are much faster for people with dozens of shared projects.",
    ],
  },
  "v0.46.1-beta": {
    cs: [
      "Report Organizace ve formátu Markdown se zase stáhne — od v0.44 potichu padal, jakmile měla organizace aspoň jeden projekt.",
      "Zobrazované jméno v Můj účet už po obnovení stránky nezmizí a další uložení ho nesmaže.",
      "Denní souhrn e-mailem přijde po restartu serveru jen jednou, ne podruhé.",
      "Sdílení odmítne překlep v e-mailu hned — dřív rozbilo sdílení celého projektu.",
      "Založení projektu už nemlčí, když se nepovede (vypršená zkušebka, plný počet účtů), a přílohy smazaných cílů se uklidí i na instancích s více než 500 soubory.",
    ],
    en: [
      "The Organization report in Markdown downloads again — since v0.44 it silently failed as soon as the organization had at least one project.",
      "The display name in My account no longer disappears after a page reload, and the next save no longer wipes it.",
      "The daily e-mail summary arrives once after a server restart, not twice.",
      "Sharing rejects a mistyped e-mail right away — before, it broke sharing for the whole project.",
      "Creating a project no longer fails silently (expired trial, seat limit), and attachments of deleted goals are cleaned up on instances with more than 500 files too.",
    ],
  },
  "v0.46-beta": {
    cs: [
      "API klíč teď jedná za svého vlastníka: přes API a AI asistenta (MCP) vidíte a upravujete i sdílené a týmové projekty — přesně to, co v aplikaci.",
      "Úroveň sdílení platí i pro klíč: čtenář i spolupracovník přes klíč odškrtnou jen svou práci, editor upravuje vše — přesně jako v aplikaci.",
      "Když přes API někomu přiřadíte práci, projekt se mu rovnou nasdílí jako spolupracovníkovi — uvidí ho v Můj den, stejně jako z aplikace.",
      "Nový nástroj MCP get_portfolio: pohled shora jako stránka Organizace — projekty, po termínu, nehýbe se, lidé.",
    ],
    en: [
      "An API key now acts as its owner: through the API and AI assistants (MCP) you see and edit shared and team projects too — exactly what you can in the app.",
      "The share level applies to keys as well: readers and collaborators tick off only their own work through a key, an editor edits everything — exactly as in the app.",
      "Assigning work to someone through the API shares the project with them as a collaborator — they see it in My day, just like from the app.",
      "New MCP tool get_portfolio: the view from above, same as the Organization page — projects, overdue, stuck, people.",
    ],
  },
  "v0.45-beta": {
    cs: [
      "V Můj účet je „Stáhnout všechna moje data“ — jeden soubor se všemi projekty, které vidíte, úkoly, komentáři, seznamem příloh, měřením času, zásobníkem nápadů a kontakty.",
      "Vedle toho „Nahrát data z exportu“ přinese celý soubor zpět — projekty s pravidly a zásobník nápadů, sem nebo do jiné instance.",
      "Funguje i po skončení zkušební doby: odkaz „Stáhnout data“ je přímo v pruhu nahoře.",
      "S vámi odejde jen to, co vidíte — cizí soukromé projekty v souboru nejsou.",
    ],
    en: [
      "My account has “Download all my data” — one file with every project you can see, tasks, comments, the attachment list, time tracking, the idea stash and contacts.",
      "Next to it, “Upload data from an export” brings a whole file back — projects with rules and the idea stash, here or into another instance.",
      "It works even after the trial has ended: the “Download data” link sits right in the top bar.",
      "Only what you can see leaves with you — other people's private projects are not in the file.",
    ],
  },
  "v0.44-beta": {
    cs: [
      "V horní liště přibyla „Organizace“ — admin a manažer vidí na jedné obrazovce, co je napříč projekty po termínu (kdo a kolik dní), jak jsou projekty daleko, co se přes 14 dní nehýbe a kdo má nejvíc restů.",
      "Počítá se jen z týmových a sdílených projektů — soukromý projekt se nezapočítává ani do součtů, a stránka říká, z čeho počítala.",
      "Tlačítko Report stáhne totéž jako Markdown (pondělní report) nebo CSV, se stejnými čísly jako na obrazovce; dole je i „Co se změnilo za 7 dní“ napříč projekty.",
      "Na stránce Úkoly jde odkazem předfiltrovat práci konkrétního člověka.",
      "Opraveno: přepnutí jazyka v menu účtu selhávalo, když byla předtím otevřená Správa organizace nebo fakturace.",
    ],
    en: [
      "The top bar gained “Organization” — admins and managers see on one screen what is overdue across projects (who and for how many days), how far projects are, what has not moved for 14+ days and who has the biggest backlog.",
      "It counts only team and shared projects — a private project is never counted, not even in the totals, and the page says what it counted.",
      "The Report button downloads the same thing as Markdown (Monday report) or CSV with the numbers you see on screen; at the bottom there is “What changed in the last 7 days” across projects.",
      "On the Tasks page a link can pre-filter the work of a specific person.",
      "Fixed: switching the language in the account menu failed after opening Organization settings or billing.",
    ],
  },
  "v0.43-beta": {
    cs: [
      "Úvodní mapa už nikoho nestraší termíny — položky prohlídky mají jen plán „chci řešit“, svítí v Můj den první dny a nikdy nezčervenají.",
      "Při prvním přihlášení se první správce jednou dozví otázku „K čemu budete killBottleneck používat?“ — firma, rodina a přátelé, nebo jen pro sebe — a úvodní mapa se tomu přizpůsobí.",
      "Každý nový účet dostane dva projekty: úvodní mapu a malý zkušební projekt podle účelu (Lepší pracovní den · Společná radost · Udělat si radost), ať Moje mapa hned dává smysl.",
      "Účel instance jde kdykoli změnit ve Správě organizace; platí pro nově pozvané, hotové mapy se nemění.",
    ],
    en: [
      "The starter map no longer scares anyone with deadlines — tour items carry only a plan (“I want to do this”), light up in My Day for the first days and never turn red.",
      "On the first login the first admin is asked once: “What will you use killBottleneck for?” — company, family and friends, or just yourself — and the starter map adapts.",
      "Every new account gets two projects: the starter map and a small trial project for the chosen purpose (A better working day · Shared joy · Treat yourself), so My map makes sense right away.",
      "The instance purpose can be changed any time in Organization settings; it applies to newly invited people, existing maps stay as they are.",
    ],
  },
  "v0.42-beta": {
    cs: [
      "V panelu Můj den přibylo číslo „U druhých po termínu“ — na první pohled vidíte, kolik práce, kterou jste zadali, už hoří.",
      "Komu práci odeberete nebo předáte jinému, dostane o tom zprávu — tichý přesun už nikoho nepřekvapí.",
      "AI agent si nově umí vypsat lidi instance (nástroj list_people) a práci přiřadí jen skutečnému členovi — překlep v e-mailu server odmítne s nápovědou.",
      "Dialog API klíčů ukazuje adresu instance a hotový příkaz pro připojení Claude Code.",
      "Tři otázky AI poradce před generováním cílů už nejsou povinné.",
    ],
    en: [
      "The My Day panel gained an “Overdue at others” number — see at a glance how much of the work you delegated is already late.",
      "Whoever loses a goal or gets it handed to someone else is now notified — a silent move no longer surprises anyone.",
      "The AI agent can list the people of the instance (list_people tool) and assigns work only to real members — a typo in an e-mail is rejected with a hint.",
      "The API keys dialog shows the instance address and a ready-made command to connect Claude Code.",
      "The three AI advisor questions before generating goals are no longer mandatory.",
    ],
  },
  "v0.41.2-beta": {
    cs: [
      "Zálohy dat si nově zašifrujete heslem — stačí při zálohování nastavit KB_BACKUP_PASSPHRASE a archiv bez něj nikdo nepřečte.",
      "Obnova umí šifrované i starší nešifrované zálohy — nic nemusíte převádět.",
      "Bezpečnostní aktualizace vestavěných knihoven.",
    ],
    en: [
      "Data backups can now be encrypted with a passphrase — set KB_BACKUP_PASSPHRASE when backing up and nobody can read the archive without it.",
      "Restore handles encrypted as well as older plain backups — nothing to convert.",
      "Security updates for the bundled libraries.",
    ],
  },
  "v0.41.1-beta": {
    cs: [
      "K hlášení chyby teď přiložíte snímek obrazovky — stačí ho vložit klávesami Ctrl+V.",
      "Hvězdička „nejdůležitější dnes/zítra“ se při přepnutí dne správně přepne a zrušení ji smaže úplně.",
      "Měření času jde nově spustit i tlačítkem přímo v levém panelu.",
      "Záznamy v panelu Měření času mají vlastní podklad a splývají méně s okolím.",
    ],
    en: [
      "Bug reports can now carry a screenshot — just paste it with Ctrl+V.",
      "The “top today/tomorrow” star switches correctly when you change the day, and clearing removes it everywhere.",
      "Time tracking can now be started right from the left panel.",
      "Entries in the time-tracking panel got their own background and blend less with their surroundings.",
    ],
  },
  "v0.41-beta": {
    cs: [
      "Kdo mapu spravuje úrovní Upravovat, může ji teď i sdílet dalším lidem.",
      "Kdo dostal práci, požádá u svého kroku o jiný termín — i s právem jen ke čtení.",
      "Seznam sdílení přiznává, kdo má na mapě práci — včetně lidí s týmovým přístupem.",
      "Externí kontakty jsou v mapě i v seznamech označené štítkem (externě).",
      "Tlačítka na kartě kroku jdou ve čtecím režimu znovu zmáčknout myší.",
    ],
    en: [
      "Anyone managing a map at the Edit level can now also share it with more people.",
      "Whoever was given work can request a different due date on their own step — even with view-only access.",
      "The sharing list admits who has work on the map — including people with team access.",
      "External contacts are marked with an (external) badge on the map and in lists.",
      "Buttons on step cards are clickable with the mouse again in read-only mode.",
    ],
  },
  "v0.40-beta": {
    cs: [
      "AI se dá připojit klíčem od OpenAI, OpenRouteru, Groqu a dalších.",
      "Stačí adresa, klíč a název modelu — tlačítko Otestovat připojení hned řekne, jestli to sedí.",
      "Diktování jde přes tutéž službu, nemusíte nastavovat nic navíc.",
      "Když model spotřebuje limit na přemýšlení a nic nenapíše, dozvíte se to.",
      "Vlastní AI rozhraní má konečně sepsaný kontrakt v dokumentaci.",
    ],
    en: [
      "AI can now be connected with a key from OpenAI, OpenRouter, Groq and others.",
      "An address, a key and a model name — Test connection tells you at once if it fits.",
      "Dictation goes through the same service, with nothing extra to set up.",
      "If a model spends its budget on thinking and writes nothing, you get told.",
      "The custom AI endpoint contract is finally written down in the docs.",
    ],
  },
  "v0.39-beta": {
    cs: [
      "Každý cíl má Životopis — kdo kdy co udělal, včetně času.",
      "Zásah automatizačního pravidla se přizná jako pravidlo, ne jako člověk.",
      "Označené cíle jde upravit najednou — stav, řešitel, termín, ikona i barva.",
      "Čáry v mapě nesou stav: zelená a stojí = hotovo, červená a rychlejší = po termínu.",
      "V okně cíle je u Příloh a Komentářů vidět počet, takže je nemusíte hledat.",
    ],
    en: [
      "Every goal now has a History — who did what and when, down to the time.",
      "An automation rule shows up as a rule, not as the person who wrote it.",
      "A selection can be edited in one go — status, owner, deadline, icon, colour.",
      "Lines carry state: green and still means done, red and faster means overdue.",
      "Attachments and Comments show a count, so you no longer hunt for them.",
    ],
  },
  "v0.38.1-beta": {
    cs: [
      "Hlášení chyb odchází anonymně — bez vaší adresy a názvu firmy.",
      "Chcete odpověď? Zaškrtnete si to a teprve tím adresu přiložíte.",
      "Odeslaná hlášení se po 30 dnech sama mažou.",
    ],
    en: [
      "Bug reports are sent anonymously — without your address or company name.",
      "Want a reply? Tick the box and only then is your address attached.",
      "Sent reports delete themselves after 30 days.",
    ],
  },
  "v0.38-beta": {
    cs: [
      "Popis cíle umí formátování — tučné, odrážky, nadpisy i odkazy.",
      "Odkaz z příloh jde vložit do popisu pod vlastním jménem.",
      "Ikon pro cíle je dvě stě, s hledáním a vlastním znakem.",
      "Chybu nebo nápad nám pošlete přímo z aplikace.",
      "Na kartě cíle je vidět, kolik má příloh.",
    ],
    en: [
      "Goal descriptions now take formatting — bold, lists, headings and links.",
      "Attachment links can go into the description under their own name.",
      "Two hundred goal icons, with search and a custom character.",
      "Report a bug or an idea straight from the app.",
      "A goal card now shows how many attachments it has.",
    ],
  },
};
