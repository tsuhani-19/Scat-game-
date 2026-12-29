# Horn OK Skate

A free browser game: skateboard into oncoming traffic on six different roads. Built with Next.js and three.js.

## Run it

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # checks that every stretch of traffic can be survived
npm run build   # writes a static site to out/
```

`out/` is plain files, so any static host can serve it.

## Put it online

Friends can only open a room link if the game is on the internet. GitHub can host it for free:

1. In the repository on GitHub, open **Settings**, then **Pages**, and set **Source** to **GitHub Actions**.
2. Open **Actions**, choose **Put the game online**, and press **Run workflow**. Every later push to `main` does this by itself.

The game then lives at `https://<owner>.github.io/<repository>/`. The steps are in `.github/workflows/deploy.yml`. On a host
that serves it from the top of a domain, such as Vercel, no settings are needed.

## How to play

| | Keyboard | Touch |
|---|---|---|
| Move, and turn at corners | ← → or A D | Swipe left or right |
| Push to go faster | ↑ or W, tap or hold | Tap |
| Brake | ↓ or S, hold | Swipe down and hold |
| Jump | Space | Swipe up |
| Trick | Space again in the air | Tap in the air |
| Turbo | Shift | Lightning button |
| Pause (a menu in a race) | P or Esc | Pause button |
| Sound | M | Sound button |

- Each push adds speed, up to 50% more than the road's own speed. It fades slowly if you stop pushing. Going faster
  earns more points.
- Every road has sharp corners. When the sign appears, steer the way it points. Miss it and you hit the kerb, which
  costs your speed and your points multiplier.
- Vehicles fill the three lanes. The gaps between lanes stay open, except for scooters.
- Pass between two vehicles for "Squeezed through", or dodge at the last moment for "Close one". Each one raises your points multiplier, up to ×5.
- Jump potholes and speed breakers. Cones and red-and-white stakes mark them.
- Coins, close calls, clean turns, tricks and ramps fill the turbo, and a lightning bolt fills it at once. Turbo adds another
  75% and sends traffic flying.
- Ramps throw you over the traffic in slow motion. There is time for two big tricks, such as a backflip and a superman, and
  two in one flight are worth double. Kickflips, shove-its and spins fit in an ordinary jump.
- After a crash, jump or tap to skip straight to the score.
- There are 22 goals, done one at a time.
- A helmet saves you from one crash. A magnet pulls in coins.
- Rename any of the four skaters on the start screen. The name shows in races and on the leaderboard.
- The skater makes funny remarks in Hindi when they crash, go flat out, hit a ramp or find a helmet, and a violin weeps for
  them. Pause the game to switch meme sounds off.
- **Flying music** plays a song of your own whenever you fly off a ramp. Choose a file and the moment it starts from. It is
  kept on your device and never uploaded, and the game itself ships with no songs.
- **Coin leaderboard** ranks the most coins in one run, on any road. It is kept on each device, with a place for each skater.
  Friends' records are added when you meet in a room, because there is no server to keep one list for the whole world.

## Play with friends

Press **Play with friends** and send the link. Up to six people can race, and the first to 1,500 m wins.

- Whoever made the room picks the road and starts the race. If they leave, the person who has been there longest takes over.
- Everyone meets the same traffic at the same distance. Vehicles are worked out separately on each computer, so another rider
  may seem to pass through one.
- A crash costs time, not the race. There is no pausing and no slow motion.
- Once someone finishes, the others have 45 seconds left.

There is no server. Browsers find each other through free public relays (the list is in `game/room.ts`), using
[Trystero](https://github.com/dmotz/trystero), and then talk directly. That has three consequences:

- Players' browsers can see each other's IP addresses, so share links with people you know.
- Some Wi-Fi and mobile networks block direct connections. Those players see a message saying so. A paid TURN server would fix it.
- A room lasts only while someone is in it.

## Roads

| Road | What is different |
|---|---|
| Sheher | City street with buses, trucks, autos and taxis |
| Pahadi Rasta | Mountain road that winds, climbs and drops between sharp corners. Fallen rocks and trees |
| Barf | Snow and ice. Moving sideways takes longer |
| Registan | Fastest road. Camel carts, and dust storms that cut how far you can see |
| Samundar | Beach road with the busiest gaps |
| Raat | City at night in the rain, lit by headlights |

Each road keeps its own best score.

To add one, describe it in `game/maps.ts`, build its scenery in `game/street.ts`, choose what you jump over in
`game/props.ts`, and draw its disc in `components/RoadPicker.tsx`. `npm test` covers it if you add it to a
`game/survive-*.test.ts` slice.

## Where things are

- `game/maps.ts`: the six roads, with their speed, traffic mix, bends, light and weather.
- `game/planner.ts`: what traffic comes and when. The rules that keep it fair are here.
- `game/skaters.ts`: who you can play as. `game/skater.ts` poses their joints every frame, and
  `game/board.ts` builds the skateboard.
- `game/course.ts`: where the road bends and climbs. `game/build.ts` has the shader that bends the picture to match. The
  game itself runs on a straight road.
- `game/assets.ts`: loads the models and photographs in `public/`, and frees them when you change road.
- `game/human.ts`: skin, hair, cloth and faces: the shading that makes the skaters look real, and their blinks and glances.
- `game/tricks.ts`: every trick, as turns, seconds and points. Add a line to add a trick.
- `game/film.ts`: the film look: motion blur, glow, shafts of sunlight, contact shadows and wet reflections. It turns itself
  down on slow devices.
- `game/people.ts`: the people on the pavement, with recorded walks. `game/pieces.ts` finds the wheels of a vehicle, so they turn.
- `game/life.ts`: birds, kites, drifting leaves and frost, lightning, rain splashes and flashing headlights.
- `game/goals.ts`: the goals.
- `game/engine.ts`: the game loop, collisions, scoring and camera.
- `game/vehicles.ts`, `street.ts`, `props.ts`: vehicles, scenery and things on the road. `game/scenery.ts` repeats scenery
  along the road, and `game/sky.ts` hangs the photographed skies.
- `game/audio.ts`: synthesised sounds.
- `game/memes.ts`: what the skater says, and when. The device's own Hindi voice says it, so there are no recordings. Add only
  lines you wrote yourself.
- `components/SkateGame.tsx`: menus, score display and controls.
- `game/race.ts`: the rules of a race, and the checks on everything other players send. `game/room.ts` connects the
  players, and `game/rival.ts` draws them.
- `components/useRaceRoom.ts`: ties a room to the game. `components/RoomPanel.tsx` is the room's screen.
- `game/flight.ts`: cuts the part of a song that plays while flying. `components/songStore.ts` keeps it on the device, and
  `components/FlightSongPanel.tsx` is where it is chosen.
- `game/coins.ts`: the coin leaderboard. `components/usePlayer.ts` stores it with the skaters' names, and
  `components/CoinBoard.tsx` shows it.
- `game/base.ts`: the folder the site is served from.
- `components/Coffee.tsx`: the **Buy me a coffee** button on the start and crash screens. Change its link there.

## Credits

The vehicles, buildings and some props are Creative Commons Attribution models, so **`public/credits.txt` must stay with the
game**. It names every author, and the start screen links to it. Skies, ground textures and plants are public domain, from
[Poly Haven](https://polyhaven.com).

The skaters and the people on the pavement are from the [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox), used
under the MIT licence. Keep `public/skaters/LICENSE.txt` with them.
