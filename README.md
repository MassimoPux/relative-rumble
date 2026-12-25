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
After the winner is shown, two of their players can go for 200 points. Send the second player out of the room. The first gets 20 seconds to answer five questions, the second gets 25 seconds on the same five and can't repeat an answer. The host taps what they say and can correct it before each answer is revealed. It needs five questions that haven't come up in that game.

## Scoring and undo
The last round is worth triple and the one before it double. Everything can be undone from the host's phone.

## High and low performance
The TV picks a mode by itself. Smart TVs get Low: the same screens with no movement, shadows or blur. To change it, open Menu on the host's phone and choose Auto, High or Low.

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
