# Relative Rumble

A two-team survey game for the living room. The TV shows the board, the host runs it from their phone, and players buzz in on theirs.

- **TV:** `/tv`. Open it on the big screen and click once for sound.
- **Host:** `/host`. Open it on the host's phone. It shows the answers, so keep it hidden.
- **Players:** `/buzz`. Scan the code on the TV and tap your name.

## How a round works
1. One player from each team faces off. The first to buzz answers; anything but the top answer gives the other player a chance to beat it.
2. The winning team plays the board or passes it to the other team.
3. The playing team guesses answers one player at a time until the board is cleared or they get three strikes.
4. After three strikes the other team gets one guess. If it's on the board they steal the bank, including that answer's points. If not, the playing team keeps it.

## Fast Money
Fast Money is the last round and decides the winner. One player from each team answers the same five questions, 30 seconds each, with the team that's behind going first. Send the second player out of the room while the first one plays. Both players can give the same answer. The host taps what they say, and can edit any answer once the clock stops, even after the winner is shown. The host can also see the full survey for all five questions at the end.

## Scoring and undo
Fast Money points are worth triple and added to the team's score. The round before it is worth double. If the scores end up level, a tiebreaker round decides it.

Everything can be undone from the host's phone.

## Looks
The game has two looks: Spotlight, a blue TV studio, and The Long Lunch. Switch between them any time from Menu on the host's phone. The TV and buzzers follow.

## High and low performance
The TV picks a mode by itself. Smart TVs get Low: the same screens with no movement, shadows or blur. To change it, open Menu on the host's phone and choose Auto, High or Low.

## Your own questions
Open `/questions` on the phone you host with. Write a question, add answers and give each one points, and it joins the game straight away. The questions stay on that device; use Copy and Paste on the page to move them. To build them in for everyone, copy them into `questions.txt`.

## Questions
Questions live in `questions.txt`, one per line, with 2 to 8 answers:

    Name something you take to the beach | Towel:38 | Sunscreen:27 | Hat:12

## Put it online with Render
New > Web Service > pick this repo. Build command `npm install`, start command `npm start`.
Set a `HOST_PIN` environment variable to stop players opening the host page.

## Run it locally
    npm install
    npm start

Then open http://localhost:3000. `npm test` runs the tests.
