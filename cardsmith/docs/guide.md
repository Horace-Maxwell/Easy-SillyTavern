<p align="right"><b>English</b> | <a href="guide.zh-CN.md">简体中文</a></p>

# Guide

What each step does, and answers to common questions. For the first start on each system, see [Installing and running](install.md). There is also a [recording of the whole flow](demo.gif), sped up.

- [The page](#the-page)
- [Character card](#character-card): [chapters](#1-the-chapters), [brief](#2-the-brief), [card and checks](#3-the-card-and-its-checks), [health check](#4-the-health-check), [saving](#5-saving)
- [World](#world)
- [From a book](#from-a-book)
- [Common questions](#common-questions)

## The page

The strip along the top shows every step, how much of it is done, and where something needs a look. The button at the bottom right is always the next step. The panel beside the page shows what you are making; press anything on it to change it. On a phone the panel opens with **See the card so far**.

**Character card**, **World** and **From a book** keep separate drafts, so switching between them loses nothing. **中文 / EN** at the top changes the language of the whole interface. The model writes in the language you write in.

## Character card

### 1. The chapters

Ten chapters: Idea, How it plays, Setting, Scene, Backstory, Character, Voice, Relationships, Plot and Opening.

Write one sentence, or start from an example, and press **Build the character**. The chapters are answered in front of you, and you can stop at any time. Then change what you like, right on the page. An answer the model wrote is marked *AI draft* until you edit it.

- **Give me ideas** offers 3 to 10 different takes on a question.
- **Suggestions** gives three short things to add to what you wrote.
- **Undo** brings back what a suggestion replaced.
- **Add a picture** gives the character a portrait. You can also drop a picture on the card.
- No name yet? The model proposes one with the first chapters, and offers more when you ask.

### 2. The brief

One page that sums up the character and the story. The card is written from it, so correct it before you go on. If the model filled in the content limits, Cardsmith asks you to confirm them here.

### 3. The card and its checks

![The card page, with what the checks found and how it will look in the chat](en/check.webp)

The card is written in pieces, and you see each one arrive. If a call fails halfway, the finished pieces are kept and **Continue** goes on from the one that is missing.

Then rules in code check it. An opening that acts for the player is rewritten by itself. Everything else is marked at the field it concerns, most with **Fix with AI**, which changes only what is wrong. The checks look at the form of a card; how the character plays is what the health check is for.

If you change an answer later, the card page says which one and offers to bring the card up to date.

### 4. The health check

Cardsmith plays four short scenes with the card, and you can watch them line by line: everyday talk, a conflict, questions about the world, and a player who hardly says anything. The model then reads every scene, and the report sorts what it found:

- **Fix in your card**: problems the card causes, with a button that applies the fix.
- **Outside the card**: problems from the model, the preset or a setting, with the setting to change. Rewriting the card would not help with these.
- **Passed**: folded away at the end.

Every problem links to its turn in the conversations, where you also see which lorebook entries were used. If the model gave no verdict on a scene, the report says so.

In SillyTavern the scenes use your own model and preset, in temporary chats. On its own, Cardsmith uses SillyTavern's default prompt layout, so your SillyTavern preset has no part in it.

### 5. Saving

In SillyTavern, the card is saved to your characters with its lorebook attached, and the health check comes after that. **Download as PNG** gives you a file to share.

On its own, the last step downloads a PNG character card (V2) with the lorebook inside. Import it in SillyTavern's character list, and say Yes when SillyTavern offers to import the lorebook the first time you open the character. Other apps that read character cards open it too.

## World

![The lorebook page, with a test message](en/world.webp)

The world has its own ten chapters: Idea, How it's told, Rules, Places, Powers, People, Past, Daily life, Player and Opening. The last step writes a lorebook:

- The overview and the rules are **always on**. The rules sit close to the latest messages, so their costs still hold in long chats.
- Places, powers, people, customs, past events and plot threads are sent only when they come up. People do not pull in other entries, and the secret is held back for the first few messages.
- Checks point out ordinary keywords, Chinese keywords of one character, too many entries that are always on, and entries that never name their subject. Titles and keywords are not sent to the model, so the text itself has to say the name.

**Try a message** shows which entries SillyTavern would send with a message, which keyword brought each one in, and about how many tokens that costs. It also tells you whether SillyTavern's recursive scan is on. Without it, naming a place does not bring in the people found there.

In SillyTavern, **Save to SillyTavern** adds the lorebook to your list, and **Turn it on for every chat** makes it active for any character. **Download as .json** gives a standard World Info file for SillyTavern and RisuAI.

## From a book

Choose a novel, a setting book or a wiki dump saved as plain text (.txt). Older Chinese files in GBK work too.

### Reading

Cardsmith splits the book into chapters by their headings and reads it part by part. Progress is saved after every part, so stopping, closing the window or losing the connection costs almost nothing.

- A fact is kept only when the passage it quotes is in the book. Names the text never uses are dropped.
- One person under several names becomes one entry. Two people who only share a form of address or an office stay two.
- Every person, place, faction, item and event gets an entry written from facts across the whole book.

**Start at** and **Read up to** choose which chapters to read, so nothing after the point where your story starts gets into the lorebook. Before it begins, the page shows which model reads the book and about how many calls that takes. The book stays on your computer; only the part being read is sent to your model.

### Check names

Lists the names that were joined into one person, and people who may be the same, each with what the book says. After you merge or split them, only the entries concerned are written again.

### What was left out

Shows how much was noted in each chapter, which parts could not be read, and what was found but has no entry. You can add an entry for any of it.

### A character card from the book

![Choosing a person, the chapter the story opens after, and who you play](en/book.webp)

Pick a person, the chapter your story opens after, and who you play. Cardsmith fills in the chapters from the notes on that person and copies sample lines word for word. Under each answer you see what the book says; answers it does not back are marked *AI draft*.

Nothing told after the chosen chapter is sent to the model, a person whose other identity is not out yet stays two people, and an answer that names somebody who only turns up later is dropped. If the character should keep a secret that the book reveals later, tick that box, and it goes into the *Secret* answer only.

### Working on the lorebook

**Source** opens an entry beside the passages it was written from. When you read the book again, or merge or split names, you first get a list of the changes, word by word, and take the ones you want. Entries you edited are not ticked, and entries you added are never touched.

## Common questions

**Which models work?** Any model that can answer in JSON; in SillyTavern, one connected under Chat Completion. Cardsmith has been tested with DeepSeek. With Text Completion it can write cards, but the health check has not been tested there.

**Can I edit the card afterwards?** Yes. It is an ordinary SillyTavern character. Your answers are stored inside it (`extensions.cardsmith`), so they travel with the card when you share it.

**How do I start another card?** Press **New card** below the panel. Cards you saved stay where they are.

**Will the health check touch my chats?** It runs in temporary chats under a neutral persona, with your global lorebooks turned off. Everything is put back at the end, or the next time SillyTavern opens if the page was closed halfway. **Stop** puts it back at once.

**The report is clean. Is the card done?** These four scenes went well with your current model and preset. Another run can still find something.

**Something failed.** The message says what to do. A wrong key or an empty balance stops the work at once, a busy service is asked again by itself, and what was finished is kept.
