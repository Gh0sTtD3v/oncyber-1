import "@oncyber/game-ui/oncyber-ui.css";
import "./hud.css";

const GAMES = {
    ribbon: {
        title: "Ribbon Run",
        verb: "Jump",
        label: "Hurdle race",
        par: "24.00 s",
        hint: "Run through gaps or jump the ribbons. Hold forward to sprint.",
        icon: '<path d="M5 6v21m3-21h17l-4 5 4 5H8z" /><path d="M9 12h7m-7 3h4" />',
    },
    bells: {
        title: "Bell Bash",
        verb: "Strike",
        label: "Bell chase",
        par: "8 pts",
        hint: "Run to a glowing bell and strike. Pink bells score triple.",
        icon: '<path d="M5 22c3-3 4-6 4-10a7 7 0 0 1 14 0c0 4 1 7 4 10H5Zm8 4c2 2 4 2 6 0M15 3h2" />',
    },
    kites: {
        title: "Kite Catch",
        verb: "Dash",
        label: "Kite chase",
        par: "8 pts",
        hint: "Catch kites on their landing rings. Gold kites earn three points.",
        icon: '<path d="m4 10 14-7 8 12-15 6-7-11Zm1 0 20 5m-7-11-7 17c0 7 9 3 10 7" />',
    },
};

const svg = (paths, view = "0 0 32 32") =>
    '<svg aria-hidden="true" focusable="false" viewBox="' +
    view +
    '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    paths +
    "</svg>";
const logo = svg(
    '<path fill="currentColor" stroke="none" d="M3 14c6-1 11 0 15 4C21 11 29 6 38 7c-8 3-11 7-14 14l-7 4c-4-6-8-9-14-11Z"/><path d="M5 29c5-2 9 2 14 0s9-2 13 0"/>',
    "0 0 41 34"
);
const arrow = svg('<path d="M6 16h18m-7-7 7 7-7 7"/>');
const people = svg(
    '<circle cx="12" cy="10" r="4"/><path d="M4 24c1-8 15-8 16 0m0-17c6 0 6 8 1 8m1 3c3 0 5 3 6 6"/>'
);

function write(element, value) {
    const next = String(value ?? "");
    if (element.textContent !== next) element.textContent = next;
}
function visible(element, value) {
    if (element.hidden === value) element.hidden = !value;
}
function raceFinish(snapshot, id) {
    const time = snapshot.round?.runners?.[id]?.finish;
    return Number.isFinite(time) ? time.toFixed(2) + " s" : null;
}
function resultValue(snapshot, player) {
    if (snapshot.game === "ribbon")
        return (
            raceFinish(snapshot, player.id) ?? Math.floor(player.score) + " m"
        );
    return player.score + (player.score === 1 ? " pt" : " pts");
}

function soloOutcome(snapshot, player) {
    const finish = snapshot.round?.runners?.[player.id]?.finish;
    const margin =
        snapshot.game === "ribbon"
            ? Number.isFinite(finish)
                ? Math.round((24 - finish) * 100)
                : -1
            : player.score - 8;
    if (margin > 0) return "You beat par!";
    if (margin === 0) return "Right on par!";
    return "Par to beat";
}

export function createHUD(element, actions) {
    const root = document.createElement("div");
    root.className = "wf-hud";
    root.innerHTML = `
    <header class="wf-head">
      <div class="wf-wordmark" data-hud="fair-title"><span class="wf-brandmark">${logo}</span><h1>Windward Fair</h1></div>
      <div class="wf-head-tools oui">
        <span class="wf-people" data-hud="fair-players">${people}<span></span></span>
        <button type="button" class="oui-button wf-utility" data-hud="fair-avatar" data-action="avatar" aria-label="Change Oncyber avatar" title="Change avatar" hidden>
          ${svg(
              '<path d="m7 6 5-3c1 5 7 5 8 0l5 3 4 6-5 3-2-3v15H10V12l-2 3-5-3 4-6Z"/>'
          )}<span>Avatar</span>
        </button>
        <button type="button" class="oui-button wf-utility" data-hud="fair-exit" data-action="exit" aria-label="Return to the Oncyber lobby" title="Return to Oncyber" hidden>
          ${svg(
              '<path d="M16 5H6v22h10m-3-11h15m-6-6 6 6-6 6"/>'
          )}<span>Oncyber</span>
        </button>
      </div>
    </header>
    <section class="wf-picker oui" data-hud="fair-tickets" aria-label="Choose an event">
      <div class="wf-tickets" role="group" aria-label="Fair events">
        ${Object.entries(GAMES)
            .map(
                ([
                    id,
                    g,
                ]) => `<button class="wf-ticket" type="button" data-choice="${id}" aria-pressed="false">
          <span class="wf-stamp">${svg(
              g.icon
          )}</span><span class="wf-ticket-copy"><span>${
                    g.label
                }</span><strong>${g.title}</strong></span></button>`
            )
            .join("")}
      </div>
      <div class="wf-admit">
        <div class="wf-guidance"><span class="wf-lobby-hint"></span><span class="wf-mode-hint"></span></div>
        <button type="button" class="wf-action wf-solo" data-action="solo">Play solo</button>
        <button type="button" class="wf-action wf-primary" data-action="start"><span></span>${arrow}</button>
      </div>
    </section>
    <div class="wf-game-head" data-hud="fair-rules" hidden>
      <span class="wf-stamp"></span>
      <div><strong class="wf-event-name"></strong><span class="wf-rule-line"></span>
        <span class="wf-target"></span>
        <button type="button" class="wf-inline" data-action="practice" hidden>Play solo while you wait</button>
      </div>
    </div>
    <div class="wf-meters" data-hud="fair-clock" hidden>
      <div class="wf-meter"><small class="wf-score-label"></small><b class="wf-score"></b></div>
      <div class="wf-meter wf-clock"><small>Time</small><b></b></div>
    </div>
    <div class="wf-count" data-hud="fair-countdown" role="status" aria-atomic="true" hidden>
      <span class="wf-small">Get ready</span><b></b>
    </div>
    <section class="wf-result oui" data-hud="fair-results" aria-label="Round results" hidden>
      <span class="wf-result-symbol"></span>
      <p class="wf-small wf-result-event"></p><h2 aria-live="polite"></h2><span class="wf-result-par" hidden></span>
      <ol class="wf-ranking"></ol>
      <div class="wf-end-buttons">
        <button class="wf-action" type="button" data-action="lobby">Fairground</button>
        <button class="wf-action wf-primary" type="button" data-action="replay"><span>Play again</span>${arrow}</button>
      </div><small class="wf-wait"></small>
    </section>`;
    element.append(root);
    const $ = (selector) => root.querySelector(selector);
    const head = $(".wf-head"),
        picker = $(".wf-picker"),
        peopleLabel = $(".wf-people span");
    const cards = [...root.querySelectorAll("[data-choice]")];
    const hint = $(".wf-lobby-hint"),
        modeHint = $(".wf-mode-hint"),
        solo = $('[data-action="solo"]'),
        start = $('[data-action="start"]');
    const goal = $(".wf-target"),
        resultPar = $(".wf-result-par"),
        practice = $('[data-action="practice"]');
    const gameHead = $(".wf-game-head"),
        rule = $(".wf-rule-line"),
        gameTitle = $(".wf-event-name");
    const icon = $(".wf-game-head .wf-stamp"),
        meters = $(".wf-meters");
    const score = $(".wf-score"),
        scoreLabel = $(".wf-score-label"),
        clock = $(".wf-clock b");
    const count = $(".wf-count"),
        countText = $(".wf-count b"),
        result = $(".wf-result");
    const resultTitle = $(".wf-result h2"),
        resultEvent = $(".wf-result-event"),
        resultIcon = $(".wf-result-symbol");
    const ranking = $(".wf-ranking"),
        wait = $(".wf-wait"),
        replay = $('[data-action="replay"]'),
        endButtons = $(".wf-end-buttons");
    const avatar = $('[data-action="avatar"]'),
        exit = $('[data-action="exit"]');
    const startText = start.querySelector("span"),
        replayText = replay.querySelector("span");
    let selected = "ribbon",
        currentGame,
        lastResult,
        lastPhase,
        previousRole,
        previousSolo = false,
        requestedSolo = false;

    function markSelected(id) {
        if (!GAMES[id]) return;
        selected = id;
        for (const card of cards) {
            const active = card.dataset.choice === id;
            if (card.getAttribute("aria-pressed") !== String(active))
                card.setAttribute("aria-pressed", String(active));
        }
    }
    function click(event) {
        const button = event.target.closest("button");
        if (!button || button.disabled) return;
        const choice = button.dataset.choice;
        if (choice) {
            markSelected(choice);
            actions.select?.(choice);
        } else {
            switch (button.dataset.action) {
                case "start":
                    requestedSolo = false;
                    actions.start?.(selected, false);
                    break;
                case "solo":
                    requestedSolo = true;
                    actions.start?.(selected, true);
                    break;
                case "practice":
                    requestedSolo = true;
                    actions.start?.(currentGame, true);
                    break;
                case "replay":
                    actions.start?.(
                        currentGame,
                        previousSolo || previousRole === "guest"
                    );
                    break;
                case "lobby":
                    actions.lobby?.();
                    break;
                case "avatar":
                    actions.avatar?.();
                    break;
                case "exit":
                    actions.exit?.();
                    break;
            }
        }
    }
    root.addEventListener("click", click);
    function update(snapshot, localId, extra = {}) {
        if (!snapshot) return;
        const { phase, players = [] } = snapshot;
        const self = players.find((p) => p.id === localId);
        const partySize = extra.partySize ?? players.length;
        const host = extra.isHost ?? snapshot.hostId === localId;
        const role = partySize <= 1 || host ? "host" : "guest";
        const isGuest = role === "guest";
        const isSolo =
            partySize <= 1 || (extra.solo ?? extra.isSolo ?? requestedSolo);
        const isTouch = extra.device === "phone" || extra.device === "touch";
        const canParty = extra.canParty ?? partySize <= 6;
        const inRound = phase === "countdown" || phase === "playing";
        const titleScreen = phase === "lobby";
        const canChoose = !isGuest && canParty;
        const gameId = GAMES[snapshot.game] ? snapshot.game : "ribbon";
        const info = GAMES[gameId];
        if (extra.device && root.dataset.device !== extra.device)
            root.dataset.device = extra.device;
        if (phase !== lastPhase) {
            root.dataset.phase = phase;
            visible(head, titleScreen);
            visible(picker, titleScreen);
            visible(gameHead, inRound);
            visible(meters, phase === "playing");
            visible(count, phase === "countdown");
            visible(result, phase === "results");
            if (titleScreen) {
                requestedSolo = false;
                lastResult = null;
            }
            lastPhase = phase;
        }
        previousRole = role;
        previousSolo = isSolo;
        if (titleScreen) {
            markSelected(GAMES[extra.selected] ? extra.selected : selected);
            visible(avatar, Boolean(actions.avatar && extra.canAvatar));
            visible(exit, Boolean(actions.exit && extra.embedded));
            const n = Math.max(players.length, partySize, 1);
            write(peopleLabel, partySize > 1 ? "Party of " + n : "Solo ticket");
            visible(start, canChoose);
            visible(solo, partySize > 1);
            solo.classList.toggle("wf-primary", !canChoose);
            write(
                startText,
                partySize > 1 ? "Start party round" : "Start event"
            );
            const chooseHint = isTouch
                ? "Tap a ticket to choose."
                : extra.device === "gamepad"
                ? "RB chooses · X starts"
                : "Q / RB chooses · E / X starts";
            write(hint, chooseHint);
            const mode = !canParty
                ? "Six seats are available per event."
                : isGuest
                ? "Your leader starts the party round."
                : partySize > 6
                ? "Six race seats. Other guests can watch."
                : partySize === 1 && extra.embedded
                ? "For multiplayer, form a party in Oncyber."
                : extra.nearby && GAMES[extra.nearby]
                ? GAMES[extra.nearby].title + " booth"
                : "";
            visible(modeHint, Boolean(mode));
            write(modeHint, mode);
            return;
        }
        if (currentGame !== gameId) {
            currentGame = gameId;
            root.dataset.event = gameId;
            icon.innerHTML = resultIcon.innerHTML = svg(info.icon);
            write(gameTitle, info.title);
        }
        if (inRound) {
            const action =
                extra.actionLabel ??
                (isTouch
                    ? "Action"
                    : extra.device === "gamepad"
                    ? "A"
                    : "Space / A");
            const watching = !self || self.spectating;
            write(
                rule,
                watching
                    ? "Spectating · Join the next round"
                    : info.hint + "  " + action + " · " + info.verb
            );
            visible(goal, isSolo && !watching);
            write(goal, "Solo par · " + info.par);
            visible(practice, watching && partySize > 1 && !isSolo);
            if (phase === "countdown") {
                write(countText, Math.max(1, Math.ceil(snapshot.remaining)));
                return;
            }
            const tracked = watching ? snapshot.standings?.[0] : self;
            const finish =
                tracked && gameId === "ribbon"
                    ? raceFinish(snapshot, tracked.id)
                    : null;
            write(
                scoreLabel,
                watching
                    ? "Leader"
                    : gameId === "ribbon"
                    ? finish
                        ? "Finish"
                        : "Distance"
                    : "Score"
            );
            write(
                score,
                finish ||
                    (gameId === "ribbon"
                        ? Math.floor(tracked?.score ?? 0) + " m"
                        : tracked?.score ?? 0)
            );
            const secs = Math.max(0, Math.ceil(snapshot.remaining ?? 0));
            write(
                clock,
                Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0")
            );
            meters.classList.toggle("wf-urgent", secs <= 5);
        } else if (phase === "results") {
            const standings = snapshot.standings || [];
            const key = JSON.stringify([
                gameId,
                localId,
                standings,
                isGuest,
                isSolo,
            ]);
            if (key === lastResult) return;
            lastResult = key;
            const winners = standings.filter((player) => player.rank === 1);
            const winner = winners[0];
            const mine = standings.find((p) => p.id === localId);
            const soloResult = isSolo && standings.length === 1 && mine;
            write(
                resultTitle,
                soloResult
                    ? soloOutcome(snapshot, mine)
                    : winners.length > 1
                    ? "A tie for first!"
                    : winner?.id === localId
                    ? "You won!"
                    : winner
                    ? winner.name + " wins!"
                    : "Round complete!"
            );
            visible(resultPar, Boolean(soloResult));
            if (soloResult) write(resultPar, "Fairground par · " + info.par);
            write(resultEvent, info.title + " · Results");
            ranking.replaceChildren(
                ...standings.map((p) => {
                    const li = document.createElement("li");
                    li.classList.toggle("wf-self", p.id === localId);
                    for (const value of [
                        p.rank + ".",
                        p.name +
                            (p.id === localId ? " (you)" : "") +
                            (p.left ? " · left" : ""),
                        resultValue(snapshot, p),
                    ]) {
                        const cell = document.createElement("span");
                        cell.textContent = value;
                        li.append(cell);
                    }
                    return li;
                })
            );
            visible(endButtons, !isGuest || isSolo);
            visible(wait, isGuest && !isSolo);
            write(wait, "Your party leader chooses the next event.");
            write(replayText, "Play again");
        }
    }
    return {
        update,
        dispose() {
            root.removeEventListener("click", click);
            root.remove();
        },
    };
}
