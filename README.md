# Writing Planning Tool

A home for your book series that runs on this computer: the books you've written, every chapter and its status, a reader, planning (ideas in pencil, scene cards, and a ledger of plot threads), a wiki for what's canon, a hand-drawn map of your world (and its moons, the other planets and the night sky over each), and search across all of it. In the Claude desktop app, Claude can look things up in it and draw your world's map for you (see [Claude](#claude)).

## Getting it

[Download the app](https://github.com/EHtut/CreativeWritingMapAndWiki/archive/refs/heads/main.zip) (a .zip file), then unzip it into a folder you'll keep, such as one in your Documents. It comes with no books, wiki or map in it: what you write is kept in a `library` folder that the app makes there, on your computer only.

To get a newer version later, download it again and copy what's in it over the old files. Your `library` folder isn't part of the download, so nothing you've written is touched.

## Starting it

1. Install Node.js once: the free "LTS" version from [nodejs.org](https://nodejs.org).
2. On Windows, double-click **Start Writing Planning Tool.cmd**. (If Windows asks whether to run a file from the internet, choose **More info**, then **Run anyway**.) On a Mac or Linux, open a terminal in the folder and run `npm start`. A small window opens, then the app opens in your browser at `http://127.0.0.1:4747`.
3. Keep that window open while you work. Close it to stop the app.

If something else is using that address, the app takes the next free one (4748, 4749…) and the window says which. Starting it again while it's running just opens the browser on the copy that's already running, unless that one is older: then the new copy takes its place.

When the app is updated while it's running, it takes up its new files by itself: just refresh the page. If it can't, a line at the top of its pages says what to do, which is usually to double-click **Start Writing Planning Tool** again. (Closing the page in your browser doesn't stop the app. Closing its window does.)

## Bringing in your books

Open **Import**, then drop in your `.txt` or `.md` files, or whole folders of them.

- One file per book, a folder of chapter files for each book, or a mix: the app works out which is which, and you can change it.
- Chapters are found from headings such as "Chapter 12", "Prologue", "Part Two", "# A Title" or numbered lines. Scene breaks are lines such as `***` or `#`, or a wider gap between paragraphs.
- Nothing is saved until you press the button at the bottom. Before that you can fix titles and book numbers, join chapters that were split by mistake, move chapters, and leave some out.
- New chapters for a book that's already on the shelf (or one you've planned but not written yet): choose that book under **Add to**. They go after its last chapter, and the app warns you if one seems to be there already.
- Word files: in Word, choose File › Save As, pick "Plain Text (.txt)" and, if it asks, "Unicode (UTF-8)". Then import the `.txt` file.
- Your own files are never changed.

## Planning

Open **Planning** and choose a book, or the whole series.

- **Ideas** are in pencil: none of them is canon until you press **Make it canon**. Canon and dropped ideas are kept, folded away under the open ones, and **Back in pencil** undoes either.
- A canon idea also waits on the wiki's front page until you press **Add to the wiki** (there or on the idea): it goes at the end of a page's text, on a page that's there or a new one, and the idea keeps a link to that page.
- **Scene cards** are scenes you mean to write: the chapter, when it happens, whose point of view, the plot threads it moves along, and anything you have to decide first (shown in red). They're kept in chapter order; the arrows move one up or down. **Mark written** when it's done: if that chapter is in the book, its plot threads are marked there on the ledger.
- **Written** lists the chapters still marked draft or needs proofreading.
- **Plot threads** shows each thread across the book's chapters. Solid: on the page in that chapter. Outlined: planned there on a scene card. Click a square to mark a chapter (or use the arrow keys and Space). The note says when a thread has gone quiet; tick **Wrapped up** on a thread that has ended and it stops asking. The whole-series view counts the chapters in each book instead.
- **Plan a new book** puts a book on the shelf before any of it is written. When chapters are, import them with **Add to** so they join its plans.

## The wiki

Open **Wiki**. Pages are sorted into People, Places, Magic, Factions, Items, Events, Cultures and Lore, and **Find a page** looks them up by name.

- **New page** asks for a title, a category, and whether it's canon or a draft (pencilled in, not settled). A new page starts with the facts its category usually needs (People: born, status, eyes, hair, magic, faction); leave any empty and it isn't shown.
- **Edit** a page for its text, its other names, notes pencilled in, facts, relationships and timeline. In the text, a blank line starts a paragraph, `[[Name]]` links to another page (`[[Name|other words]]` shows other words), `[[Name#Powers]]` to a section of it and `[[#Powers]]` to a section of the same page, `##` starts a heading, `- ` a list item, and `*italics*` and `**bold**` work. A link to a page that isn't there yet shows in red; click it to make the page. **Remove this page…** is at the bottom of the edit page.
- **Personality and Powers:** a person's edit page has a box for each, and the page shows them under their own headings (leave one empty and it isn't shown). Any other page can have them too: **Add a section** on its edit page.
- **Contents:** a page lists its headings and sections in a **Contents** box at the top; click one to jump to it. The address then points at that section, so a bookmark or a section link opens the page there.
- **Retcons:** change a fact's value and the edit page offers to keep it as a retcon. The page then shows "Retconned from …" under the fact, with the erratum slip (old value, new value, and your reason) a click away. Untick a retcon note when editing to take it off the page.
- **Pictures:** the plate beside the text holds the page's main picture, as big as the column allows. Drop a picture on it, click it to choose one, or select it and paste (Ctrl+V). **More pictures** below the text takes up to 300 more, each with a caption, and any of them can become the main picture. JPEG, PNG, WebP, GIF and AVIF files work.
- **Timeline:** events with a year appear on the page and, with every other page's, on the **World timeline**. Write years the same way on every page (as numbers; negative for before your calendar starts). The same event on more than one page (the same year and the same words) is one row on the World timeline, listing every page it's on.
- **Appears in** lists the chapters a page's name and other names turn up in, as whole words with their capitals, so a page called "Mira Vale" with the other name "Mira" finds both.
- **What links here** lists the pages that link to it, and open ideas in Planning that mention it are noted near the bottom.
- **History** keeps the page's earlier versions. Open one to read it, and **Bring this version back** if you want it again (the version it replaces is kept too).
- What you type on the edit page is kept in this browser until you save, so closing the tab or moving to another page loses nothing: next time you edit the page, it offers your changes back. If the page was changed elsewhere meanwhile, saving warns you first.
- The front page lists canon ideas waiting for a page and names that keep turning up in your books with no page yet (a rough guess: click one to make its page, or × if it isn't a name). A word you take out goes in the **Not names** list under them, where a click puts it back. Words such as she, he and they are never counted as names.

## Search

The box at the top of every page searches the wiki, your chapters and planning as you type. Press `/` to jump to it (when you're not typing in another box).

- Words are found from their start, whatever their capitals and accents: `thorn` finds Thornwick and thorns, but not washthorn. Put a word in quotes for that whole word only (`"Mira"` finds Mira but not Miranda), or several in quotes for those words together (`"green eyes"`).
- With more than one word, every one has to be there: in the same paragraph of a chapter, or on the same wiki page or planning item.
- Narrow a search by adding any of these (the main ones are beside the results too: click one to add it):
  - `type:person` for one kind of thing: person, place, magic, faction, item, event, culture or lore (wiki pages), idea, scene or thread (planning), or chapter.
  - `in:chapters` for one part of the library: chapters, wiki or planning.
  - `status:draft` for ideas in pencil, draft pages and chapters, and notes pencilled in on a page. Also `status:canon`, `dropped`, `planned`, `written`, `proofreading` and `proofread`.
  - `before:409` or `after:409` for timeline events before or after that year.
  - `book:2` for one book, by its number or a word of its title.
  - The same kind twice means either: `type:person type:place`.
- **All**, **Wiki**, **Chapters** and **Planning** show one part of the results at a time. **Include retconned facts** also finds the old values of facts you've retconned, in red.
- Open a result and the words are marked on that page. The bar above them steps from one to the next, goes back to the search, or clears the marks. A planning result is outlined on the planning page.
- **Retcon check:** beside the results, the app looks through your chapters for wording a retcon replaced: the old value's words in the same sentence as the fact's name (or the page's name, for names and numbers). If Mira's eyes went from green to grey, a chapter that still says "her green eyes" shows up there, and its link opens the chapter at that sentence. It's a rough guess: it can miss one, or catch a sentence that's fine. Untick a retcon note on the page and it's no longer checked.

## The map

Open **Map**. You sketch the world in pencil and say what each shape is, and the map inks it for you on paper.

- **Sketch** (the pencil tool): draw a loop for an area or an open line, then pick what it is. A loop can be land, a patch of terrain, a forest, marsh, lake, town, city, landmark, region or country; a line can be mountains, a river, a road or a border. The map suggests one (a loop out at sea is probably land, a loop round a town that town grown into a city, a line that reaches the sea a river). **Leave it in pencil** keeps it as a plain pencil line.
- **Lines wander by themselves.** A river, a road or a border you draw bends between the points you gave it as a real one does: rivers swing from side to side and widen from a trickle at the source to an open mouth, roads curve gently, and borders are ragged, between regions and countries too. So a quick line will do. **How winding** on its card goes from just as you drew it to wild.
- **Regions and countries** are two different things. A **region** is a stretch of land, such as a valley or a great forest, whoever rules it: it has a thin border, and can have a ground of its own. A **country** is who rules the land: a line in its colour runs along its borders, and all of its land lights up in that colour while it's selected. So a forest shared by two countries is one forest with two countries drawn over it. **Make it a country** and **Make it a region** on a card turn one into the other. Countries that meet share a border, and each has a colour unlike its neighbours' (**Colour** on its card changes it).
- **Redraw** a line that isn't where you want it: **Redraw its border** on a shape's card (or its coast, shore, edge, walls or course, and **Redraw part of it** for a border line or a road). Draw the wrong part again, starting and ending on the line, as many times as you like, then press **Done**. A loop over an edge adds what's outside it, or cuts a piece off if it's mostly inside. Whatever shares that stretch moves with it: the country next door, or the border line along it. Close up, the line goes just where you draw it; from further off, one that runs right beside a border or a coast goes on to that. You can also draw over a line with the pencil, and the map offers to redraw what's under it. **Undo** takes a stroke back.
- **The ground:** land is coloured by what it is: plains, meadows, farmland, steppe, savanna, desert, badlands, jungle, woodland, wetland, moor, tundra, snow, bare rock or ash. Left to itself, the map goes by the climate: on a globe, snow and tundra round the poles, heat round the middle, the driest land between the two and far inland, and greener land by the sea, rivers and forests, with bare rock round the mountains. (A flat earth is cold at its rim, and a world of ice, sand or embers has a climate to match.) To say what it is yourself:
  - Name it. A region called The Salt Desert is a desert, and The Fields of Roses are meadows.
  - Or pick one under **Ground** on the card of a land, region, country, forest or marsh. **Automatic** leaves it to its name and the climate again.
  - Or draw a loop, choose **Terrain** and pick one: a patch of anything, anywhere, whatever region it's in.
  - What you choose is most of the ground there, not all of it. The rest is what would turn up among it in that spot: a desert goes to badlands by the mountains and savanna along a river, and plains to meadow where it's damp and fields round a town.
- **Trees:** each forest is made of trees of its own, and the map has 15 kinds. Left to itself it goes by the climate: snowy firs near the poles, firs, pines and birches in the cold, oaks and beeches where it's mild, cypresses and acacias where it's dry, palms and jungle in the heat, and willows by the water. A name can say it too (The Willow Woods, Birchwood), or pick one under **Trees** on the forest's card. Autumn leaves, blossom, dead trees and giant mushrooms grow only where you say so (and dead trees where the ground is ash).
- **The map tidies the edges**, so you needn't draw exactly. A river ends at the sea, a lake or the river it runs into: what you drew past the shore is left off, and one that stops just short runs on to it. A road that ends at a town, or a little short of one, runs on into the middle of it, one that passes close by the middle goes through it, and one that ends beside another road runs on to meet it. Two that come into a town side by side run into one. Mountains keep off the water, and a town drawn on a range sits on the side of one of them (unless a river there leaves it no room). Forests, marshes, terrain, regions and countries keep to the land, and where the edge of one runs near the coast or a border you drew, it goes on to that and follows it. (A region drawn at sea keeps to the sea, and one drawn round islands and the water between them is left as it is.) Where two regions (or two countries) overlap, they share a border down the middle of the overlap. Your sketches themselves don't change: tick **Your sketch lines** under **Layers** to see them.
- **Select** something with the move tool (the one that's on to begin with) by clicking it or its name, and its card opens beside the map. Where areas lie over each other, a click gets the smallest, so a region under a great forest, or a country over one, can still be selected. The card's **Also here** lists the other things where you clicked: click one to select that instead. What you've drawn or named is also listed further down, under **Everything on the map**.
- The same sketch always comes out the same. **Another version** inks it again a different way (Undo puts the old one back). The slider under its name sets how ragged a shore is, how dense a forest, how tall the mountains, how winding a line, how crowded a town or how big a landmark.
- **Grow a world** (the mountains button) grows land over the whole world on show by itself, the way real land forms: the plates of the world's crust push up mountains where they meet, and the coasts get bays, headlands and islands. Rivers run downhill to the sea, with lakes, forests and marshes. Choose **How much land**, **One great land, or many islands** (on floating islands, **A few big islands, or many small ones**), and whether rivers, lakes, mountains and forests grow too. What you've drawn stays, and the new land keeps clear of it. **Grow another** grows a new one in place of the last, except the parts you've named, linked to the wiki, given years or made canon, and the land under those or under a town, pin or note. **Undo** puts the old one back. In **Everything on the map**, what the map grew is counted under **Grown by the map** until you name it. **Grow the poles**, lower down, grows only the land over the top and bottom of a globe, as far as you say, and leaves the rest of the map as it is.
- **Start over…** (at the bottom of **Grow a world**) wipes everything on the map on show, canon or not, with its street maps, pins and notes, and grows a new world in its place. It says first what would go, and asks again. Your wiki, your books and the other worlds aren't touched, and **Undo** brings it all back.
- **Make it realistic** (on a land you sketched) grows a real coast round your sketch, with bays, headlands and islands off the shore, and mountains, rivers, lakes and forests on it. **Another version** grows it again another way; move **How ragged the shore** first for a wilder or tamer coast. **Back to my sketch** puts your line back, without what grew with it.
- New shapes are drafts, and their names are a little paler; **Make canon** inks the name in full. A shape is lettered once you give it a name, except that a river's shows only on the street maps it runs through, and a road's or a border's only when you select it.
- **Names** keep clear of each other and of towns and pins, and off shores, rivers and mountains where they can; trees make way for them. A name there's no room for waits until you zoom in, the least important first. Select something and its name shows whatever the crowd.
- **Cities:** a town is small and round; a city fills an outline, as big as you like, with straight walls and a tower at each corner, broad streets, gardens and great buildings, and piers where it meets the water. Draw a loop and choose **City**, or select a town and press **Make it a city**: it keeps its name, its place, its wiki page and what you drew on its street map. **Make it a city** on a small region's card fills that region, growing the town inside it if there's one. **How big** on a town's or a city's card makes it bigger or smaller, and **Make it a town** turns a city back. Two cities drawn up against each other share the wall between them, with a gate in it. (If they're really one place, draw one city and make each part of it a **District** on its street map.) A town inside a city shares the city's streets.
- **Landmarks** are places with a picture and a name, and no streets: ruins, a castle, a tower, a lighthouse, a cave, a mine, standing stones, a great tree, a shipwreck and more, on land or out at sea. Draw a small loop where it stands, choose **Landmark**, then pick what's there. **What it is** and **How big** are on its card. **Make it a landmark** on a town's card turns the town into one (unless something's drawn on its street map), and **Make it a town** turns it back.
- **Street maps:** zoom into a town or a city (scroll, double-click it, or **Zoom into the street map**) and its streets fade in: walls, streets, houses, the building in the middle that its roads run to, its river, and the slopes of the mountain it's on. Sketch inside it while you're zoomed in to add a district, building, garden, wall, street or canal. A street you draw runs on to a road, another street or the middle when it stops just short of one, and a wall you draw gets a gate wherever a road or a street goes through it.
- **Buildings:** a building you draw on a street map is drawn from above as what it is: a castle, palace, temple, academy, library, town hall, guildhall, market hall, barracks, arena, prison, forge, stables, bathhouse and more. **In the middle** on a town's or a city's card says which of them stands where its roads meet, or leaves an open square there. Each building stands in a yard of its own that the streets open into, with the houses round it. It keeps to about where and how big you drew it, but the map moves it off a wall, a river or another building, and turns it to face its street. A wall you draw round a building is its own: what's inside is its grounds, with no houses.
- **Pins** (the pin tool) put wiki pages on the map: click a spot, then pick a page or start a new one. A person's pins are their journey: each has a year, the map shows them at their latest pin for its year, and a dotted line joins their pins in order. A pin with no year is where they start. An event shows from its year (its own, or its page's first timeline year), in red in that year.
- **Notes** (the note tool) are pencil notes written on the map. Drag a pin or a note with the move tool to move it.
- **Erase** (the eraser, or select something and press Delete) offers **Undo** for a few seconds. Erasing a town or a city erases its street map too.
- **World time:** the strip under the map moves through the years of the wiki's timelines, the pins and the shapes, with each book shown over the years its timeline events cover. Give a shape a first and last year and it's on the map only in those years; a town or a city after its last year is shown in ruins. **Play** runs through the years.
- **The wiki:** select a shape to link it to a wiki page, or start a page for it; it then goes by the page's title. Each wiki page has an **On the map** box listing its shapes and pins (each opens the map there) and a button to pin it.
- **Trace over a scan:** under **Layers**, put a picture of a map you drew on paper under this one, sketch over it, and fade it with the slider. **Layers** also hide or show the ground's colours, countries, towns and landmarks, people, events, borders and rivers, notes and your sketch lines.
- **People on the map** stand as pawns: their main picture from the wiki in a ring of their colour (their initial if there's no picture). Click a face to open their page, or drag it to move that pin. People in the same place stand side by side. When the years play, each one travels to their next pin in the year before they get there, along the roads where there are any; **How they get here** on a pin chooses **By road** or **Straight across**.
- Zoom in on a street map far enough and its houses show their roofs.
- Arrow keys move the map, `+` and `-` zoom, Escape drops an unfinished sketch or stops pinning, and Tab reaches the towns. On a touch screen, pinch to zoom.

### Planets, moons and space

- Zoom out from the map (or press **Out to space**, the planet button) and your world lifts off the paper. Drag to spin it. Zoom out further to see the sun and every world round it; click one to fly to it, and double-click it (or zoom in) to land on its map. Each world has a map of its own, sketched like the first.
- A globe's map is the whole world, unrolled like a map of the Earth. Its left and right edges are where it meets itself round the back, and its top and bottom are the poles, so land near them looks stretched on the map. Land you draw up to the top or bottom edge closes over the pole, and lands that come up to the left and right edges join round the back. You start in the middle of it; drag to see the rest, and **Back to the middle of the map** (the frame button) brings you back. A flat earth's or floating islands' map shows all of it at once.
- **The worlds** beside space lists them all. **Add a planet** and **Add a moon** make new ones.
- Select a world to change it: its name, its shape (**Globe**, **Flat earth**, a tipped disc with its rock showing at the rim, or **Floating islands**, a floating rock for each piece of land you draw on it, and a few bare ones until you draw any), what it is where nothing is drawn (open sea, bare rock, ice, sand, embers, or gas and storms), how big it is, and which planet a moon goes round. **Another version** gives it other craters, cracks, dunes, storms or islands. It can have a wiki page like a shape. **Erase** offers **Undo**; erasing a planet erases its moons and everything on them. The home world can't be erased.

### The night sky

- **Look up at the night sky** (the star button) shows the sky over the world you're on: its stars, the band of the galaxy, and its moons and the other planets where they'd be, as big and as lit as they'd look from there. Drag to look round, scroll to see more or less of it. **Back to the map** (or Escape) goes back.
- **Draw a constellation** (the second tool): click from star to star (click one you've joined to carry on from it), then press Enter or double-click and give it a name. Backspace takes back the last star and Escape drops them. Each world keeps its own constellations.
- Beside the sky: **Turn the sky through the night** and **The hour of the night** turn it; **Other worlds in its sky** and **Its constellations** turn to look at one. Select a constellation to rename it, **Add stars to it** or **Erase** it (with Undo); the eraser tool erases one you click.

## Claude

In the Claude desktop app on this computer, Claude can look things up in your story world and draw your map for you, through the **story-world** connector that comes with the app. (It doesn't work in Claude in a web browser.)

- **Reading:** Claude can search everything, read wiki pages (what's canon, what's a draft, what's pencilled in, what was retconned and why), your books chapter by chapter, and Planning. Ask it to check the facts before it writes a scene.
- **The map:** Claude sees a picture of a world's map as the map inks it, with a grid to read places off, and a list of what's on it. It can grow a world, start it over, draw continents and islands from rough outlines (made realistic, as **Make it realistic** does), grow just the poles, add towns, cities and landmarks, mountain ranges, rivers, roads, borders, lakes, forests, marshes, regions, countries and patches of terrain, say what the ground is, what colour a country is, what a forest is made of and what stands in the middle of a town, resize a town or make it a city, name things, link them to wiki pages, pin people and places, erase, and undo its own changes (ask it to). If the map is open in the app, it changes as Claude draws, and the bottom of the map says what Claude did.
- **What it can't do:** change the wiki, your books or Planning, or change or erase anything you've made canon on the map. What it draws starts as a draft; make it canon when you're happy with it. A shape's card says when Claude drew it, and your own Undo, Erase and editing work on Claude's shapes as on yours.
- The app doesn't have to be open: if it isn't running, the connector starts it, and it stops again when you quit the Claude app (start the app yourself first if you want it to keep running after that). When the app is updated, the connector takes up its new files by itself. Claude only ever works on the `library` folder next to `app`.

**Setting it up** (once):

1. In the Claude desktop app, open **Settings**, then **Developer**, then **Edit Config**. That shows the file `claude_desktop_config.json`; open it in Notepad.
2. Add the `mcpServers` part below inside the outer `{ }`, keeping what's already there (put a comma after the part before it). Change the second path to where this folder is on your computer, with every `\` written twice, and change it again if you ever move the folder. (On a Mac, the first path is what `which node` says in a terminal, and paths have a single `/`.)

   ```json
   "mcpServers": {
     "story-world": {
       "command": "C:\\Program Files\\nodejs\\node.exe",
       "args": ["C:\\Users\\your name\\Documents\\Writing Planning Tool\\app\\connector.js"]
     }
   }
   ```

3. Quit the Claude app completely (right-click its icon by the clock and choose Quit) and open it again. **story-world** is then listed under the connectors in a chat.

## Where your work is saved

Everything is in the `library` folder next to `app`, as plain files you can open yourself. The folder appears the first time you start the app. To back up everything you've written, copy that folder. (If the app is somewhere that OneDrive, Dropbox or the like looks after, that's done for you.)

- Each book is a folder in `library\books`, with every chapter as a `.txt` file. You can edit a chapter in any text editor and the app picks up the change. Don't rename chapter files by hand: the app finds them by name, and a renamed one shows as "File missing".
- Before a book's details or cover change, the old copy is kept in `library\history`.
- Planning (ideas, scene cards and plot threads) is in `library\planning.json`. Before each change the previous copy is kept in `library\history\planning`, the newest 100 of them.
- Each wiki page is a `.json` file named after its title, in its category's folder: `library\wiki\People`, `library\wiki\Places` and so on. Renaming a page, or moving it to another category, renames or moves its file. Its pictures are in `library\wiki\pictures\<page id>`, under their own file names. Before each change the previous version is kept in `library\history\wiki\<page id>`, the newest 200 of them. Edit pages in the app rather than by hand: a damaged file is listed on the wiki's front page and left out until it's fixed. The words you said aren't names are in `library\wiki\not-names.json`.
- The map is `library\map\map.json` (the worlds, the shapes on each whether you sketched them, the map grew them or Claude drew them, the pins, the pencil notes and the constellations), with the scan you're tracing over beside it. Before a change the previous copy is kept in `library\history\map`, at most one a minute and the newest 100 of them; a scan you take away or replace goes there too. The file says which version of the app saved it: if an older copy of the app that was still running saves over it, and drops what it doesn't know about, the app puts that back from those copies.
- Removing a book moves its folder into `library\trash`, and removing a wiki page moves its file and pictures there; nothing is deleted. To bring one back, move it back where it was.
- A copy of every imported file is kept in `library\originals`.
- The full layout is described at the top of `app\library.js`.

## Privacy

The app only listens on this computer (`127.0.0.1`), so nothing on your network or the internet can reach it, and other websites open in your browser can't change anything in it. The one thing it loads from the internet is its three fonts (IM Fell English, Inter and the handwriting font Caveat, from Google Fonts); without a connection it uses Georgia, your system font and Segoe Print instead.

When you use Claude with it (see [Claude](#claude)), what Claude reads (wiki pages, chapters, Planning, the map and its picture) goes to Claude as part of that chat, as anything you paste into a chat would.

## Built so far

Update this section whenever a part of the app is added or changed.

- **Books:** import with chapter and scene finding, including adding chapters to a book already on the shelf; the shelf with covers; each book's chapters with their status (planned, draft, written, needs proofreading, proofread); the reader; names that keep turning up in a book (a rough guess, nothing saved).
- **Planning:** ideas in pencil that you make canon or drop; scene cards; the chapters in progress; the plot-thread ledger for each book and for the whole series; planning a book before it's written.
- **Wiki:** pages in eight categories with links (to whole pages or their sections), a contents box, Personality and Powers sections, facts, retcons and erratum slips, a main picture and more pictures, relationships, timelines and the world timeline (the same event on several pages is one row), the chapters each page turns up in, every version kept and restorable, canon ideas moved in from Planning, and names in the books with no page yet (minus the words you said aren't names).
- **Search:** the wiki, chapters and planning at once from the box at the top, with filters, the words marked on the pages it opens, and the retcon check for chapters that still have a retconned fact's old wording.
- **Map:** sketches inked as land, terrain, forests, marshes, lakes, mountains, rivers, roads, borders, regions, countries, landmarks, towns and cities (which fill an outline of any size, and share a wall where two meet), with land coloured by its ground (from the climate, a place's name, or what you pick, varying from place to place), 15 kinds of tree (likewise), lines that wander like real rivers, roads and borders, rivers ending at the water, roads running into their towns and each other, mountains under the towns drawn on them, areas keeping to the land and following the coasts and borders beside them, regions and countries sharing their borders, any line put right by drawing over it, and no name over another; anything on it selected by a click on it or its name, whatever lies over it; street maps to zoom into (down to the houses' roofs) and draw on, with 22 kinds of building, each in its own yard among the streets, one of them in the middle; pins for wiki pages, with people as pawns wearing their wiki portraits, travelling along the roads as the years play; pencil notes; the year strip with towns in ruins after their last year; links to and from wiki pages; tracing over a scan; worlds the map grows itself (plates, coasts, rivers, lakes, mountains, forests and marshes), land over a globe's poles, starting a world over, and sketched lands made realistic; planets and moons (globes, whose map is the whole world unrolled, flat earths and floating islands), each with its own map, out to the sun; the night sky over each world, with the other worlds in it and constellations you draw.
- **Claude:** the story-world connector for the Claude desktop app. Claude searches and reads the wiki, the books and Planning, looks at a picture of the map, and draws on it (growing or starting over a world, realistic lands from outlines, towns, cities, landmarks, countries, rivers, the ground and the rest, names, wiki links and pins), with its own undo and never touching what's canon. A map open in the app shows its changes as they happen.
- **Not built yet:** an inbox where Claude's suggestions for the wiki and Planning wait for your approval, and chapter drafts from Claude kept beside yours; Royal Road links; the spellbook (a magic section for planning spells).

## For tinkering

- `app\server.js` is the local server, `app\library.js` reads and writes the library, `app\fresh.js` has them take up new files while they run, and `app\public` is the app itself: `app.js` draws the pages, `parser.js` finds chapters and scenes, `plan.js` works out the plot-thread ledger, `wiki.js` reads the wiki's formatting, links, names and timelines, `search.js` reads what's typed in the search box, finds it, and makes the retcon check's guesses, `atlas.js` inks the map from your sketches and what the map grew (coasts, trees, mountains, rivers, towns and cities with their street maps), works out what's where and finds the way along the roads, `areas.js` works out how far regions, countries, forests and the rest go (to a coast, a border or each other), `mend.js` what a line you draw again changes, `places.js` has the landmarks and buildings (add a kind to `MARKS` or `BUILDINGS` there, with its picture, and it's in the app), `sites.js` where each building stands and how the streets and houses go round it, `trees.js` has the kinds of tree and says what each forest is made of (add a kind to `TREES` there, with its drawings, and it's in the app), `trim.js` cuts what's drawn down to what shows, which keeps moving the map smooth, `ground.js` works out what the ground is all over it, and its colours (`CLIMATE` near its top says which ground is where, and `KIN` what each kind gives way to), `terrain.js` grows worlds and makes sketched lands realistic, `names.js` finds each name on the map a place where it covers no other, `space.js` draws the worlds in space and the night sky, and `map-page.js` draws the map page and its tools. `app\connector.js` is the Claude connector, and `app\picture.js` draws the picture of the map it shows Claude.
- A change to a page's own files shows when you refresh it. The server and the connector take up a change to theirs the next time they're asked for something. If the new files can't be run, the app goes on with the ones it has, and a line at the top of its pages says what's wrong.
- Run the tests with `npm test` (or `node --test "app/tests/*.test.js"`).
- Start options: `node app\server.js --port 4800 --library "D:\Another library" --open`. The connector takes the same `--port` and `--library`.
- It needs nothing but Node.js: no packages to install.
