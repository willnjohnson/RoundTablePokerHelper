// ==UserScript==
// @name           Neopets Round Table Poker Helper
// @description    Aids user (or autoplays) Neopets Round Table Poker
// @namespace      GreaseMonkey
// @version        1.0
// @author         @willnjohnson
// @match          *://*.neopets.com/games/draw_poker/round_table*
// @grant          none
// ==/UserScript==

/*
Author's note:
I've only won Rounds 1 and 2 with this script while on autoplay.

You'd probably be better off actually playing this game, because this autoplayer cannot make human judgment.
*/

(async function () {
  "use strict";

  // --- GLOBAL STATE & CONFIGURATION ---
  let debugMode = true; // Default to true, toggle with UI button
  let currentPendingButton = null; // Stores the button to be clicked in debug mode
  let proposedAction = "N/A"; // Global variable to store the action to display

  // DELAY CONSTANTS (can be adjusted for faster/slower play)
  const DELAYS = {
    general: { min: 850, max: 1250 },
    continue: { min: 750, max: 950 },
    cardSelect: { min: 700, max: 950 },
    betAdjust: { min: 100, max: 300 },
  };

  // Game state variables
  let currentPotAmount = 0;
  let lastBetAmount = 0; // The amount of the current bet to match or raise
  let myCurrentNp = 0;
  let myHandStrength = {
    rank: -1,
    highCard: 0,
    pairs: [],
    threeOfAKind: null,
    fourOfAKind: null,
    handName: "UNKNOWN",
  };
  let currentTournamentHandNumber = 0; // Tracks the current hand number within the tournament
  let totalHandsInTournament = 5; // Default, updated from UI
  let isDiscardRound = false; // Tracks if it's the discard round (used for AI betting logic)

  // This flag helps prevent redundant resets on the *same page load* when the "Each player antes" message is visible.
  let hasHandStateBeenResetForThisPage = false;
  // This helps track the "passive monster" hand (Occasion 1 smile, then checks)
  let playersWhoSmiledInitially = new Set();


  // --- AI PLAYER INFO (Loaded/Saved to localStorage) ---
  const PLAYER_INFO_DEFAULT = {
    "Friar Asquith": {
      imageBase: "bruce",
      present: false, // Is this player currently active in the hand (not folded)?
      currentMood: "0",
      initialMood: null, // Mood at the very start of their first hand in the tournament.
      cardsDiscarded: null,
      confirmedHandRank: null, // Hand rank confirmed by specific tells in the current hand.
      checkedAfterInitialHappy: false, // True if they smiled initially and then checked their first action
      isFirstActionInBettingRound: false, // True if they've taken their first action (CHECK/BET/CALL/RAISE) in the current betting round.
    },
    "Footpad Joe": {
      imageBase: "kacheek",
      present: false,
      currentMood: "0",
      initialMood: null,
      cardsDiscarded: null,
      confirmedHandRank: null,
      checkedAfterInitialHappy: false,
      isFirstActionInBettingRound: false,
    },
    "Lady Vanella": {
      imageBase: "aisha",
      present: false,
      currentMood: "0",
      initialMood: null,
      cardsDiscarded: null,
      confirmedHandRank: null,
      checkedAfterInitialHappy: false,
      isFirstActionInBettingRound: false,
    },
    "Nigel of Meridar": {
      imageBase: "meerca",
      present: false,
      currentMood: "0",
      initialMood: null,
      cardsDiscarded: null,
      confirmedHandRank: null,
      checkedAfterInitialHappy: false,
      isFirstActionInBettingRound: false,
    },
    Prudella: {
      imageBase: "kiko",
      present: false,
      currentMood: "0",
      initialMood: null,
      cardsDiscarded: null,
      confirmedHandRank: null,
      checkedAfterInitialHappy: false,
      isFirstActionInBettingRound: false,
    },
    Kalandra: {
      imageBase: "kau",
      present: false,
      currentMood: "0",
      initialMood: null,
      cardsDiscarded: null,
      confirmedHandRank: null,
      checkedAfterInitialHappy: false,
      isFirstActionInBettingRound: false,
    },
    Chortle: {
      imageBase: "ixi",
      present: false,
      currentMood: "0",
      initialMood: null,
      cardsDiscarded: null,
      confirmedHandRank: null,
      checkedAfterInitialHappy: false,
      isFirstActionInBettingRound: false,
    },
    "Commander Lazarr": {
      imageBase: "draik",
      present: false,
      currentMood: "0",
      initialMood: null,
      cardsDiscarded: null,
      confirmedHandRank: null,
      checkedAfterInitialHappy: false,
      isFirstActionInBettingRound: false,
    },
  };
  let PLAYER_INFO = {}; // Will be loaded from localStorage

  // --- HAND RANK ENUM ---
  const HandStrength = {
    HIGH_CARD: 0,
    ONE_PAIR: 1,
    TWO_PAIR: 2,
    THREE_OF_A_KIND: 3,
    STRAIGHT: 4,
    FLUSH: 5,
    FULL_HOUSE: 6,
    FOUR_OF_A_KIND: 7,
    STRAIGHT_FLUSH: 8,
    ROYAL_FLUSH: 9,
  };

  // --- UTILS ---
  const getRandomDelay = (type = "general") => {
    const { min, max } = DELAYS[type] || DELAYS.general;
    return Math.floor(Math.random() * (max - min + 1)) + min;
  };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const getIntValue = (selector) =>
    parseInt(document.querySelector(selector)?.textContent.replace(/,/g, "") || "0", 10);
  const q = (selector) => document.querySelector(selector);
  const qa = (selector) => document.querySelectorAll(selector);

  // --- LOCAL STORAGE MANAGEMENT ---
  function saveGameState() {
    try {
      localStorage.setItem("pokerAutoplay_PLAYER_INFO", JSON.stringify(PLAYER_INFO));
      localStorage.setItem("pokerAutoplay_currentTournamentHandNumber", currentTournamentHandNumber);
      localStorage.setItem("pokerAutoplay_totalHandsInTournament", totalHandsInTournament);
      localStorage.setItem("pokerAutoplay_isDiscardRound", isDiscardRound);
      localStorage.setItem("pokerAutoplay_hasHandStateBeenResetForThisPage", hasHandStateBeenResetForThisPage);
      localStorage.setItem("pokerAutoplay_playersWhoSmiledInitially", JSON.stringify(Array.from(playersWhoSmiledInitially)));
      console.log("[LocalStorage] Game state saved.");
    } catch (e) {
      console.error("[LocalStorage] Failed to save game state:", e);
    }
  }

  function loadGameState() {
    try {
      const storedPlayerInfo = localStorage.getItem("pokerAutoplay_PLAYER_INFO");
      if (storedPlayerInfo) {
        PLAYER_INFO = JSON.parse(storedPlayerInfo);
        for (const playerName in PLAYER_INFO_DEFAULT) {
          if (!PLAYER_INFO[playerName]) {
            PLAYER_INFO[playerName] = { ...PLAYER_INFO_DEFAULT[playerName] };
          } else {
            Object.assign(
              PLAYER_INFO[playerName],
              { ...PLAYER_INFO_DEFAULT[playerName], ...PLAYER_INFO[playerName] },
            );
          }
        }
      } else {
        PLAYER_INFO = { ...PLAYER_INFO_DEFAULT };
      }
      currentTournamentHandNumber = parseInt(
        localStorage.getItem("pokerAutoplay_currentTournamentHandNumber") || "0",
        10,
      );
      totalHandsInTournament = parseInt(
        localStorage.getItem("pokerAutoplay_totalHandsInTournament") || "5",
        10,
      );
      isDiscardRound = localStorage.getItem("pokerAutoplay_isDiscardRound") === "true";
      hasHandStateBeenResetForThisPage = localStorage.getItem("pokerAutoplay_hasHandStateBeenResetForThisPage") === "true";

      const storedPlayersWhoSmiledInitially = localStorage.getItem("pokerAutoplay_playersWhoSmiledInitially");
      if (storedPlayersWhoSmiledInitially) {
          playersWhoSmiledInitially = new Set(JSON.parse(storedPlayersWhoSmiledInitially));
      } else {
          playersWhoSmiledInitially = new Set();
      }
      console.log("[LocalStorage] Game state loaded.");
    } catch (e) {
      console.error("[LocalStorage] Failed to load game state, initializing new:", e);
      PLAYER_INFO = { ...PLAYER_INFO_DEFAULT };
      currentTournamentHandNumber = 0;
      totalHandsInTournament = 5;
      isDiscardRound = false;
      hasHandStateBeenResetForThisPage = false;
      playersWhoSmiledInitially = new Set();
    }
  }

  function clearGameState() {
    localStorage.removeItem("pokerAutoplay_PLAYER_INFO");
    localStorage.removeItem("pokerAutoplay_currentTournamentHandNumber");
    localStorage.removeItem("pokerAutoplay_totalHandsInTournament");
    localStorage.removeItem("pokerAutoplay_isDiscardRound");
    localStorage.removeItem("pokerAutoplay_hasHandStateBeenResetForThisPage");
    localStorage.removeItem("pokerAutoplay_playersWhoSmiledInitially");
    PLAYER_INFO = { ...PLAYER_INFO_DEFAULT };
    currentTournamentHandNumber = 0;
    totalHandsInTournament = 5;
    isDiscardRound = false;
    hasHandStateBeenResetForThisPage = false;
    playersWhoSmiledInitially = new Set();
    console.log("[LocalStorage] Game state cleared.");
  }

  // --- UI CONTROLS ---
  function createUIControls() {
    const controlsDiv = document.createElement("div");
    controlsDiv.style.cssText = `
            position: fixed;
            top: 10px;
            right: 10px;
            background: rgba(0, 0, 0, 0.7);
            color: white;
            padding: 10px;
            border-radius: 8px;
            z-index: 10000;
            font-family: Arial, sans-serif;
            font-size: 14px;
            display: flex;
            flex-direction: column;
            gap: 5px;
        `;

    const nextActionButton = document.createElement("button");
    nextActionButton.textContent = "Next Action (A)";
    nextActionButton.style.cssText = `
            padding: 5px 10px;
            background: #008CBA;
            color: white;
            border: none;
            border-radius: 4px;
            cursor: pointer;
            ${debugMode ? "" : "opacity: 0.5; cursor: not-allowed;"}
        `;
    nextActionButton.disabled = !debugMode;
    nextActionButton.onclick = () => {
      if (debugMode && currentPendingButton) {
        console.log(`[DEBUG MODE] Executing: "${currentPendingButton.value}"`);
        const buttonToClick = currentPendingButton;
        currentPendingButton = null;
        nextActionButton.disabled = true;
        const formToSubmit = buttonToClick.closest("form");
        if (formToSubmit) {
          formToSubmit.submit();
          saveGameState();
        } else {
          console.error("[DEBUG MODE] No form found to submit for pending button.");
        }
      }
    };

    controlsDiv.appendChild(nextActionButton);
    document.body.appendChild(controlsDiv);

    // AI Player Info Table (left)
    const aiInfoTable = document.createElement("table");
    aiInfoTable.id = "pokerAiInfoTable";
    aiInfoTable.style.cssText = `
            position: fixed;
            top: 10px;
            left: 10px;
            background: rgba(0, 0, 0, 0.7);
            color: white;
            padding: 10px;
            border-radius: 8px;
            z-index: 9999;
            font-family: Arial, sans-serif;
            font-size: 12px;
            border-collapse: collapse;
        `;
    aiInfoTable.innerHTML = `
            <thead>
                <tr style="background: rgba(255,255,255,0.1);">
                    <th style="padding: 5px; border: 1px solid #333;">NPC</th>
                    <th style="padding: 5px; border: 1px solid #333;">Mood</th>
                    <th style="padding: 5px; border: 1px solid #333;">Discards</th>
                    <th style="padding: 5px; border: 1px solid #333;">Likely Hand</th>
                </tr>
            </thead>
            <tbody></tbody>
        `;
    document.body.appendChild(aiInfoTable);

    // Proposed Action Display
    const proposedActionDiv = document.createElement("div");
    proposedActionDiv.id = "pokerProposedAction";
    proposedActionDiv.style.cssText = `
            position: fixed;
            top: 10px;
            left: 50%;
            background: rgba(0, 0, 0, 0.7);
            color: white;
            padding: 10px;
            border-radius: 8px;
            z-index: 10000;
            font-family: Arial, sans-serif;
            font-size: 14px;
        `;
    proposedActionDiv.innerHTML = `<b>Proposed Action:</b> <span id="proposedActionValue">N/A</span>`;
    document.body.appendChild(proposedActionDiv);


    window._updateNextActionButtonState = () => {
      if (nextActionButton) {
        nextActionButton.disabled = !debugMode || !currentPendingButton;
        nextActionButton.style.opacity = nextActionButton.disabled ? "0.5" : "1";
        nextActionButton.style.cursor = nextActionButton.disabled ? "not-allowed" : "pointer";
      }
    };
  }

  // Function to update the Proposed Action UI
  function updateProposedActionUI(actionText) {
      const elem = q("#proposedActionValue");
      if (elem) {
          elem.textContent = actionText;
      }
  }

  function updateAITable() {
    const tbody = q("#pokerAiInfoTable tbody");
    if (!tbody) return;

    tbody.innerHTML = "";

    Object.keys(PLAYER_INFO).forEach((name) => {
      const ai = PLAYER_INFO[name];

      if (!ai.present && ai.initialMood === null) {
          return;
      }

      const row = document.createElement("tr");
      row.style.border = "1px solid #333";

      // Determine mood to display: prioritize current, fall back to initial if current is neutral
      let moodToDisplay = ai.currentMood;
      if (ai.currentMood === '0' && ai.initialMood !== null) {
          moodToDisplay = ai.initialMood;
      }

      const moodEmoji =
        moodToDisplay === "1"
          ? "😊 Happy"
          : moodToDisplay === "-1"
            ? "😔 Sad"
            : "😐 Normal";

      let likelyHandName = "Unknown"; // Default: Unknown for the current hand

      // **PRIORITY 1: FOLDED State**
      // If player is explicitly not present and their folded image is found.
      if (!ai.present && q(`img[src*="/players/${ai.imageBase}_fold.gif"]`)) {
          likelyHandName = "FOLDED";
      }
      // **PRIORITY 2: Confirmed Hand Rank for current hand**
      // Only display `confirmedHandRank` if it has been explicitly set in the *current hand* (i.e., not null).
      // This is the core fix to ensure 'Unknown' at fresh start.
      else if (ai.confirmedHandRank !== null) {
          likelyHandName = Object.keys(HandStrength).find((key) => HandStrength[key] === ai.confirmedHandRank);
          // Special labels for specific confirmed hands
          if (ai.checkedAfterInitialHappy && ai.confirmedHandRank === HandStrength.THREE_OF_A_KIND) {
              likelyHandName = "Monster (3 Aces+)";
          } else if (ai.cardsDiscarded === 1 && ai.initialMood === "0" && ai.currentMood === "1" && (ai.confirmedHandRank === HandStrength.FLUSH || ai.confirmedHandRank === HandStrength.STRAIGHT)) {
              likelyHandName = "Strong Draw Hit (Flush/Straight)";
          }
      }
      // **PRIORITY 3: General Mood (if no specific confirmed rank for THIS hand yet)**
      // This applies at the start of a hand, before discards, based on initial mood reads.
      else if (ai.currentMood === "1") { // If current mood is happy (Occasion 1)
          likelyHandName = "Good Hand (Happy)";
      } else if (ai.currentMood === "-1") { // If current mood is sad (Occasion 1)
          likelyHandName = "Weak/Bluff (Sad)";
      }


      row.innerHTML = `
                <td style="padding: 5px; border: 1px solid #333;">${name}</td>
                <td style="padding: 5px; border: 1px solid #333;">${moodEmoji}</td>
                <td style="padding: 5px; border: 1px solid #333;">${ai.cardsDiscarded !== null ? ai.cardsDiscarded : "N/A"}</td>
                <td style="padding: 5px; border: 1px solid #333;">${likelyHandName}</td>
            `;
      tbody.appendChild(row);
    });
  }

  // --- BUTTON CLICKING with DEBUG ---
  async function clickButton(
    valuePartial,
    buttonType = "submit",
    usePartialMatch = false,
    delayType = "general",
    customSelector = null,
  ) {
    let button = customSelector
      ? q(customSelector)
      : q(
          `input[type="${buttonType}"]${
            usePartialMatch ? '[value^="' + valuePartial + '"]' : '[value="' + valuePartial + '"]'
          }`,
        );

    if (!button) {
      console.log(
        `[clickButton] Button not found: type="${buttonType}", value ${
          usePartialMatch ? "starts with" : "equals"
        } "${valuePartial}"${customSelector ? ` (selector: ${customSelector})` : ""}.`,
      );
      updateProposedActionUI("ERROR: Button not found!"); // Display error
      return false;
    }

    const actualVal = button.value;
    const delayMs = getRandomDelay(delayType);
    proposedAction = actualVal; // Set proposed action immediately
    updateProposedActionUI(proposedAction); // Update UI display

    if (debugMode) {
      console.log(`[DEBUG MODE] Action "${actualVal}" ready. Waiting ${delayMs}ms.`);
      currentPendingButton = button;
      window._updateNextActionButtonState();
      return true;
    } else {
      console.log(`[clickButton] Clicking "${actualVal}" after ${delayMs}ms delay.`);
      await sleep(delayMs);
      const formToSubmit = button.closest("form");
      if (formToSubmit) {
        formToSubmit.submit();
        saveGameState();
        return true;
      }
      console.error("[clickButton] No form found to submit for button:", button);
      updateProposedActionUI("ERROR: Form not found!"); // Display error
      return false;
    }
  }

  // --- DEBUG KEY LISTENER ---
  document.addEventListener("keydown", async (event) => {
    if (debugMode && event.key.toLowerCase() === "a" && currentPendingButton) {
      const buttonToClick = currentPendingButton;
      currentPendingButton = null;
      window._updateNextActionButtonState();
      console.log(`[DEBUG MODE] 'A' pressed. Executing: "${buttonToClick.value}"`);
      const formToSubmit = buttonToClick.closest("form");
      if (formToSubmit) {
        formToSubmit.submit();
        saveGameState();
      } else {
        console.error("[DEBUG MODE] No form found to submit for pending button.");
      }
    }
  });

  // --- CARD PARSING ---
  function parseCardImage(imgSrc) {
    const [rankStr, suitStr] = imgSrc.split("/").pop().split("_");
    const rank = parseInt(rankStr, 10) === 1 ? 14 : parseInt(rankStr, 10);
    const suit = suitStr.replace(".gif", "");
    return { rank, suit };
  }

  // New robust getter for my cards with retries
  async function getReliableMyCards(retries = 5, delayMs = 50) {
      let cards = [];
      for (let i = 0; i < retries; i++) {
          cards = Array.from(document.querySelectorAll(
              'table[width="540"][height="130"] td[align="center"] a[onclick^="set_card("] img[src*="/cards/"]'
          )).map(img => ({
              ...parseCardImage(img.src),
              originalIndex: img.closest('a')?.onclick.toString().match(/\('(\d+)'\)/)?.[1] || null
          }));

          if (cards.length === 5) {
              return cards;
          }
          console.log(`[My Hand Parsing] Retrying card detection (${i + 1}/${retries}). Found ${cards.length} cards.`);
          await sleep(delayMs);
      }
      console.error(`[My Hand Parsing] Failed to reliably detect 5 cards after ${retries} attempts. Returning incomplete data.`);
      return cards;
  }


  const getCardRankName = (rank) => {
    switch (rank) {
      case 14:
        return "Ace";
      case 13:
        return "King";
      case 12:
        return "Queen";
      case 11:
        return "Jack";
      case 10:
        return "Ten";
      case 1:
        return "Ace(low)";
      default:
        return String(rank);
    }
  };

  // --- HAND EVALUATION ---
  function evaluateHand(cards) {
    if (!cards || cards.length !== 5)
      return {
        rank: HandStrength.HIGH_CARD,
        highCard: 0,
        pairs: [],
        threeOfAKind: null,
        fourOfAKind: null,
        handName: "HIGH_CARD",
      };

    const ranks = cards.map((c) => c.rank).sort((a, b) => a - b);
    const suits = cards.map((c) => c.suit);
    const counts = ranks.reduce((acc, r) => ({ ...acc, [r]: (acc[r] || 0) + 1 }), {});

    const uniqueRanksCount = Object.keys(counts).length;
    const isFlush = new Set(suits).size === 1;

    let isStraight = false;
    let straightHighCard = 0;
    if (uniqueRanksCount === 5) {
      if (ranks[4] - ranks[0] === 4) {
        isStraight = true;
        straightHighCard = ranks[4];
      }
      if (
        !isStraight &&
        ranks.includes(14) &&
        ranks.includes(2) &&
        ranks.includes(3) &&
        ranks.includes(4) &&
        ranks.includes(5)
      ) {
        isStraight = true;
        straightHighCard = 5;
      }
    }

    let rank = HandStrength.HIGH_CARD;
    const pairs = Object.entries(counts)
      .filter(([, count]) => count === 2)
      .map(([r]) => parseInt(r))
      .sort((a, b) => b - a);
    const threeOfAKind = parseInt(Object.entries(counts).find(([, count]) => count === 3)?.[0] || "0");
    const fourOfAKind = parseInt(Object.entries(counts).find(([, count]) => count === 4)?.[0] || "0");

    if (fourOfAKind) rank = HandStrength.FOUR_OF_A_KIND;
    else if (threeOfAKind && pairs.length) rank = HandStrength.FULL_HOUSE;
    else if (isFlush && isStraight)
      rank =
        straightHighCard === 14 && ranks[0] === 10
          ? HandStrength.ROYAL_FLUSH
          : HandStrength.STRAIGHT_FLUSH;
    else if (isFlush) rank = HandStrength.FLUSH;
    else if (isStraight) rank = HandStrength.STRAIGHT;
    else if (threeOfAKind) rank = HandStrength.THREE_OF_A_KIND;
    else if (pairs.length === 2) rank = HandStrength.TWO_PAIR;
    else if (pairs.length === 1) rank = HandStrength.ONE_PAIR;

    const highCard = isStraight && straightHighCard !== 0 ? straightHighCard : ranks[ranks.length - 1];

    return {
      rank,
      highCard,
      pairs,
      threeOfAKind,
      fourOfAKind,
      handName: Object.keys(HandStrength).find((k) => HandStrength[k] === rank),
    };
  }

  // --- DISCARD STRATEGY ---
  async function discardStrategy(myHandStrength) {
    const cards = await getReliableMyCards(); // Use the new robust getter here

    if (cards.length !== 5) {
        console.error(`[Discard Strategy] Unable to read 5 cards for discard decision! Aborting discard strategy and clicking DISCARD without changes. Hand: ${JSON.stringify(cards)}`);
        updateProposedActionUI("DISCARD (ERROR - NO CARDS)"); // Indicate problem in UI
        await clickButton("DISCARD"); // Safety fallback to avoid getting stuck
        return;
    }


    let cardsToDiscardIndexes = [];
    const selectCardForDiscard = async (originalIndex) => {
      console.log(`[Discard] Toggling card with ID: ${originalIndex}`);
      q(`a[onclick="set_card('${originalIndex}');return false;"]`)?.click();
      await sleep(getRandomDelay("cardSelect"));
    };

    console.log(`[Discard] My hand: ${myHandStrength.handName}`);

    switch (myHandStrength.rank) {
      case HandStrength.ROYAL_FLUSH:
      case HandStrength.STRAIGHT_FLUSH:
      case HandStrength.FOUR_OF_A_KIND:
      case HandStrength.FULL_HOUSE:
      case HandStrength.FLUSH:
      case HandStrength.STRAIGHT:
        console.log("[Discard] Strong hand, no discard.");
        updateProposedActionUI("DISCARD (No cards changed)");
        break;
      case HandStrength.TWO_PAIR:
        cardsToDiscardIndexes = cards
          .filter((c) => !myHandStrength.pairs.includes(c.rank))
          .map((c) => parseInt(c.originalIndex));
        updateProposedActionUI(`DISCARD (${cardsToDiscardIndexes.length} cards)`);
        break;
      case HandStrength.ONE_PAIR:
        cardsToDiscardIndexes = cards
          .filter((c) => c.rank !== myHandStrength.pairs[0])
          .map((c) => parseInt(c.originalIndex));
        updateProposedActionUI(`DISCARD (${cardsToDiscardIndexes.length} cards)`);
        break;
      case HandStrength.HIGH_CARD:
      default:
        console.log("[Discard] High Card hand. Discarding 4 lowest (keeping highest).");
        cardsToDiscardIndexes = cards
          .sort((a, b) => a.rank - b.rank) // Sort ascending by rank
          .slice(0, 4) // Take the 4 lowest to discard
          .map((c) => parseInt(c.originalIndex));
        updateProposedActionUI(`DISCARD (${cardsToDiscardIndexes.length} cards - High Card)`);
        break;
    }

    cardsToDiscardIndexes = cardsToDiscardIndexes.slice(0, 4);

    if (cardsToDiscardIndexes.length > 0) {
      console.log(`[Discard] Final cards to discard: ${cardsToDiscardIndexes.join(", ")}`);
      for (const idx of cardsToDiscardIndexes) await selectCardForDiscard(idx);
    }
    await clickButton("DISCARD");
  }

  // --- BETTING STRATEGY ---
  async function bettingStrategy(myHandStrength, currentPotAmount, lastBetAmount, myCurrentNp) {
    const myHandRank = myHandStrength.rank;
    const minBetIncrement = isDiscardRound ? 20 : 10;

    console.log(`[Betting Strategy] My Hand: ${myHandStrength.handName} (Rank: ${myHandRank})`);
    console.log(`[Betting Strategy] Last Bet: ${lastBetAmount}, Pot: ${currentPotAmount}, My NP: ${myCurrentNp}`);
    console.log(`[Betting Strategy] Is Discard Round: ${isDiscardRound}`);
    console.log(`[Betting Strategy] Minimum Bet Increment: ${minBetIncrement}`);

    const activeAIPlayers = Object.values(PLAYER_INFO).filter((ai) => {
      const playerInfoDiv = Array.from(
        qa(
          'td[bgcolor="LightSeaGreen"], td[bgcolor="orange"], td[bgcolor="LightCoral"], td[bgcolor="LightSkyBlue"], td[bgcolor="Gray"]',
        ),
      ).find((d) => d.textContent.includes(Object.keys(PLAYER_INFO).find((name) => PLAYER_INFO[name] === ai)));
      return ai.present && playerInfoDiv;
    });

    let strongestOpponentRank = HandStrength.HIGH_CARD;
    let numOpponentsWithStrongHand = 0; // Number of opponents with confirmed Two Pair or better
    let numPassiveMonsters = 0; // Count of opponents detected as having passive monster hand (3 Aces+)

    activeAIPlayers.forEach((ai) => {
      let estRank = HandStrength.HIGH_CARD;
      if (ai.confirmedHandRank !== null) {
          estRank = ai.confirmedHandRank;
      } else if (ai.currentMood === '1') {
          estRank = HandStrength.TWO_PAIR;
      }

      if (estRank > strongestOpponentRank) {
        strongestOpponentRank = estRank;
      }
      if (estRank >= HandStrength.TWO_PAIR) {
        numOpponentsWithStrongHand++;
      }
      if (ai.checkedAfterInitialHappy) {
          numPassiveMonsters++;
      }

      console.log(
        ` - ${Object.keys(PLAYER_INFO).find(name => PLAYER_INFO[name] === ai)}: Mood: ${ai.currentMood}, Discards: ${
          ai.cardsDiscarded !== null ? ai.cardsDiscarded : "N/A"
        }, Likely Hand Rank: ${estRank} (${Object.keys(HandStrength).find(k => HandStrength[k] === estRank)})${ai.checkedAfterInitialHappy ? " (Passive Monster!)" : ""}`,
      );
    });
    console.log(`[Opponent Analysis] Strongest Opponent Likely Rank: ${strongestOpponentRank}`);
    console.log(`[Opponent Analysis] # Opponents with Strong Hand (2P+): ${numOpponentsWithStrongHand}`);
    console.log(`[Opponent Analysis] # Passive Monsters (3 Aces+): ${numPassiveMonsters}`);


    const setBetAmountAndClick = async (targetAmount, isBet = false) => {
      const buttonName = isBet ? "BET" : "RAISE";
      const button = q(`input[type="submit"][value="${buttonName}"]`);
      if (!button) {
        console.log(`[Betting] ${buttonName} button not found.`);
        updateProposedActionUI(`ERROR: ${buttonName} button not found.`);
        return false;
      }
      const amountInput = q(`input[type="text"][name="x_${buttonName.toLowerCase()}_amount"]`);
      if (amountInput && !debugMode) {
        let finalAmount = Math.max(minBetIncrement, Math.min(targetAmount, myCurrentNp));
        if (!isBet && lastBetAmount > 0) {
          finalAmount = Math.max(lastBetAmount + minBetIncrement, finalAmount);
        }
        amountInput.value = finalAmount;
        console.log(`[Betting] Setting ${buttonName} amount to: ${finalAmount}`);
        await sleep(getRandomDelay("betAdjust"));
      }
      updateProposedActionUI(`${buttonName} ${amountInput ? amountInput.value : ""}`);
      return await clickButton(buttonName);
    };

    const hasCallButton = q('input[type="submit"][value="CALL"]');
    const hasFoldButton = q('input[type="submit"][value="FOLD"]');
    const hasRaiseButton = q('input[type="submit"][value="RAISE"]');
    const hasBetButton = q('input[type="submit"][value="BET"]');
    const hasCheckButton = q('input[type="submit"][value="CHECK"]');

    // --- Decision Logic ---

    // A) Check if we can afford to play (if facing a bet)
    if (lastBetAmount > 0 && myCurrentNp < lastBetAmount) {
      console.log(`[Betting] Cannot afford to call ${lastBetAmount}. FOLD.`);
      updateProposedActionUI("FOLD (Cannot Afford)");
      if (hasFoldButton) return await clickButton("FOLD");
      return false;
    }

    // B) Mandatory Fold: "If your hand after discarding is a High Card and any player bets anything, fold."
    if (isDiscardRound && myHandRank === HandStrength.HIGH_CARD) {
      console.log("[Betting] My hand is High Card in discard round and opponent bet. FOLDING as per guide.");
      updateProposedActionUI("FOLD (High Card Post-Discard)");
      if (hasFoldButton) return await clickButton("FOLD");
      return false;
    }

    // C) Player's turn and action decision

    // Scenario 1: First to act in a betting round (lastBetAmount is 0)
    if (lastBetAmount === 0) {
      if (myHandRank >= HandStrength.ONE_PAIR) {
        console.log(`[Betting] First to act. Have ${myHandStrength.handName}. BET minimum.`);
        updateProposedActionUI("BET");
        return await setBetAmountAndClick(minBetIncrement, true);
      } else {
        console.log("[Betting] First to act. Weak hand. CHECK.");
        updateProposedActionUI("CHECK");
        return await clickButton("CHECK");
      }
    }

    // Scenario 2: Responding to a bet (lastBetAmount > 0)

    // Very Strong Hands (Royal Flush, Straight Flush, Four of a Kind, Full House)
    if (myHandRank >= HandStrength.FULL_HOUSE) {
      console.log(`[Betting] Monster hand: ${myHandStrength.handName}.`);
      if (hasRaiseButton) {
        console.log("[Betting] Monster hand, RAISE big!");
        updateProposedActionUI("RAISE (Monster - All In)");
        return await setBetAmountAndClick(myCurrentNp);
      } else if (hasCallButton) {
        console.log("[Betting] Monster hand, cannot raise, CALL.");
        updateProposedActionUI("CALL (Monster)");
        return await clickButton("CALL");
      }
    }

    // Strong Hands (Flush, Straight, Three of a Kind)
    if (myHandRank >= HandStrength.THREE_OF_A_KIND) {
      console.log(`[Betting] Strong hand: ${myHandStrength.handName}.`);
      if (strongestOpponentRank > myHandRank && strongestOpponentRank >= HandStrength.FULL_HOUSE) {
        console.log("[Betting] Strong hand, but opponent likely has monster. CALL.");
        updateProposedActionUI("CALL (Opponent Monster)");
        if (hasCallButton) return await clickButton("CALL");
      }
      if (hasRaiseButton && (numOpponentsWithStrongHand === 0 || numPassiveMonsters === 0)) {
        console.log("[Betting] Strong hand, raising to build pot / against weak/non-monster opponent.");
        updateProposedActionUI("RAISE (Strong)");
        return await setBetAmountAndClick(lastBetAmount + minBetIncrement * 2);
      } else if (hasCallButton) {
        console.log("[Betting] Strong hand, cannot raise/not advisable, CALL.");
        updateProposedActionUI("CALL (Strong)");
        return await clickButton("CALL");
      }
    }

    // Medium Hands (Two Pair, One Pair)
    if (myHandRank >= HandStrength.ONE_PAIR) {
      console.log(`[Betting] Medium hand: ${myHandStrength.handName}.`);
      if ((strongestOpponentRank >= HandStrength.THREE_OF_A_KIND || numPassiveMonsters > 0) && myHandRank <= HandStrength.ONE_PAIR) {
        console.log("[Betting] My Pair vs. perceived strong/monster opponent. FOLDING.");
        updateProposedActionUI("FOLD (Opponent Strong)");
        if (hasFoldButton) return await clickButton("FOLD");
      }
      if (myHandRank === HandStrength.ONE_PAIR && lastBetAmount >= myCurrentNp / 3 && lastBetAmount > minBetIncrement * 2) {
         console.log("[Betting] My One Pair, but bet is too high. FOLDING.");
         updateProposedActionUI("FOLD (Bet Too High)");
         if (hasFoldButton) return await clickButton("FOLD");
      }

      if (myHandRank === HandStrength.TWO_PAIR && (numOpponentsWithStrongHand === 0) && hasRaiseButton) {
        console.log("[Betting] Two Pair, opponents seem weak. RAISE.");
        updateProposedActionUI("RAISE (Two Pair)");
        return await setBetAmountAndClick(lastBetAmount + minBetIncrement);
      } else {
        console.log("[Betting] Medium hand, CALL.");
        updateProposedActionUI("CALL (Medium)");
        if (hasCallButton) return await clickButton("CALL");
      }
    }

    // Weak Hand: High Card (Pre-discard round, facing a bet)
    if (myHandRank === HandStrength.HIGH_CARD) {
        if (lastBetAmount <= minBetIncrement) {
            console.log("[Betting] My hand is High Card (pre-discard), opponent bet minimum. CALLING to see discards.");
            updateProposedActionUI("CALL (High Card Pre-Discard)");
            if (hasCallButton) return await clickButton("CALL");
        } else {
            console.log("[Betting] My hand is High Card (pre-discard), opponent made a significant bet/raise. FOLDING.");
            updateProposedActionUI("FOLD (High Card Pre-Discard, High Bet)");
            if (hasFoldButton) return await clickButton("FOLD");
        }
    }

    // Default to Fold if no specific action taken and FOLD is available
    if (hasFoldButton) {
      console.log("[Betting] No specific action determined, defaulting to FOLD.");
      updateProposedActionUI("FOLD (Default)");
      return await clickButton("FOLD");
    }

    console.log("[Betting] No valid betting action could be determined and no fold option.");
    updateProposedActionUI("NO ACTION POSSIBLE"); // Should ideally not happen if buttons exist
    return false;
  }

  // --- AI STATE MANAGEMENT ---
  /**
   * Resets per-hand specific data for AI players.
   * `initialMood` is NOT reset here as it persists for the tournament.
   */
  function resetAIPlayerHandData() {
    console.log("[AI State] === Resetting AI player per-hand data for NEW HAND ===");
    for (const playerName in PLAYER_INFO) {
      Object.assign(PLAYER_INFO[playerName], {
        present: false, // Reset presence, will be re-detected shortly
        currentMood: "0",
        cardsDiscarded: null,
        confirmedHandRank: null, // Critical: Set this to null on new hand
        checkedAfterInitialHappy: false, // Reset this for the new hand
        isFirstActionInBettingRound: false, // Reset this for the new betting round
      });
    }
    isDiscardRound = false;
    hasHandStateBeenResetForThisPage = true; // Mark as reset for the current page load
    playersWhoSmiledInitially.clear(); // Clear for new hand (Occasion 1 is about to happen)
    saveGameState();
  }

  /**
   * Resets ALL AI player data, including initial mood, typically at tournament end.
   */
  function resetAllAIPlayerData() {
      console.log("[AI State] === Resetting ALL AI player data for NEW TOURNAMENT ===");
      for (const playerName in PLAYER_INFO) {
          Object.assign(PLAYER_INFO[playerName], {
              present: false,
              currentMood: "0",
              initialMood: null, // This is the key difference: initialMood is reset
              cardsDiscarded: null,
              confirmedHandRank: null,
              checkedAfterInitialHappy: false,
              isFirstActionInBettingRound: false,
          });
      }
      hasHandStateBeenResetForThisPage = false;
      playersWhoSmiledInitially.clear(); // Clear for new tournament
      saveGameState();
  }


  async function updateAIStates() {
    // 1. Check for "Each player antes" message as the primary new hand indicator
    const anteMessageElement = document.evaluate(
        '//font[@color="white" and contains(., "Each player antes")]',
        document,
        null,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null
    ).singleNodeValue;
    const isAntePhase = anteMessageElement !== null;

    // Reset logic: Only trigger `resetAIPlayerHandData` once when `isAntePhase` becomes true for a given page load.
    if (isAntePhase && !hasHandStateBeenResetForThisPage) {
        console.log(`[Game State] Detected 'Each player antes' message. Triggering per-hand AI data reset.`);
        resetAIPlayerHandData(); // This also sets hasHandStateBeenResetForThisPage = true
    } else if (!isAntePhase && hasHandStateBeenResetForThisPage) {
        hasHandStateBeenResetForThisPage = false;
        console.log(`[Game State] Exited Ante phase. Resetting hasHandStateBeenResetForThisPage flag.`);
    }


    // Update tournament hand number
    const handNumText = q('table[width="540"][height="35"] tbody tr:nth-child(2) td:nth-child(2) b')
      ?.textContent.trim();
    const match = handNumText?.match(/(\d+) of (\d+)/);
    if (match) {
      currentTournamentHandNumber = parseInt(match[1], 10);
      totalHandsInTournament = parseInt(match[2], 10);
    }

    // Determine if it's the discard round by looking for the "DISCARD" button
    isDiscardRound = !!q('input[type="submit"][value="DISCARD"]');
    console.log(`[Game State] Is Discard Round: ${isDiscardRound}`);


    // Select all player information divs
    const playerInfoDivs = document.querySelectorAll(
      'td[bgcolor="LightSeaGreen"], td[bgcolor="orange"], td[bgcolor="LightCoral"], td[bgcolor="LightSkyBlue"], td[bgcolor="Gray"]',
    );

    for (const playerName in PLAYER_INFO) {
      const playerState = PLAYER_INFO[playerName];
      const div = Array.from(playerInfoDivs).find((d) => d.textContent.includes(playerName));

      if (div) {
        playerState.present = true;

        const playerImg = div.closest("table")?.querySelector(`img[src*="/players/${playerState.imageBase}"]`);
        if (playerImg) {
          const currentMood = playerImg.src.includes("_happy")
            ? "1"
            : playerImg.src.includes("_sad")
              ? "-1"
              : "0";
          if (playerState.currentMood !== currentMood) {
            console.log(`[AI State] Mood for ${playerName} changed from ${playerState.currentMood} to ${currentMood}`);
            playerState.currentMood = currentMood;

            // Occasion 2 mood changes (after discards). Nigel special case.
            if (isDiscardRound && playerName === "Nigel of Meridar") {
                console.log(`[AI State] Ignoring Nigel of Meridar's mood at Occasion 2.`);
            } else if (playerState.currentMood === "1") {
                if (playerState.confirmedHandRank === null || playerState.confirmedHandRank < HandStrength.TWO_PAIR) {
                    playerState.confirmedHandRank = HandStrength.TWO_PAIR;
                    console.log(`[AI State] ${playerName} now has Two Pair+ from current happy mood.`);
                }
            }
          }

          // Set initial mood (Occasion 1)
          if (playerState.initialMood === null && !isAntePhase) {
            playerState.initialMood = currentMood;
            console.log(`[AI State] Initial mood for ${playerName} set to ${currentMood}`);
            if (currentMood === "1") {
                playerState.confirmedHandRank = HandStrength.TWO_PAIR;
                playersWhoSmiledInitially.add(playerName);
                console.log(`[AI State] ${playerName} confirmed Two Pair+ from initial happy mood. Added to initial smile list.`);
            }
          }
        }
      } else if (playerState.present) {
        const foldedImg = q(`img[src*="/players/${playerState.imageBase}_fold.gif"]`);
        if (foldedImg) {
          playerState.present = false;
          console.log(`[AI State] ${playerName} FOLDED.`);
        } else {
          if (
            document.body.innerHTML.includes("you lost this tournament.") ||
            document.body.innerHTML.includes("You won the tournament.")
          ) {
            resetAllAIPlayerData();
            console.log(`[AI State] Tournament end detected. All AI player data fully reset.`);
            return;
          } else {
            playerState.present = false;
            console.log(`[AI State] ${playerName} is no longer PRESENT (likely left current hand).`);
          }
        }
      }
    }
    saveGameState();
    updateAITable(); // Update the table after all states are processed
  }

  // --- Parse messages for AI Discard and Betting Actions ---
  // This function will look for specific chat messages that indicate AI actions.
  function parseGameMessagesForAIUpdates() {
    const chatMessages = document.querySelectorAll('td[width="540"][align="center"] font[color="white"]');

    for (const msg of chatMessages) {
        const text = msg.textContent.trim();
        for (const playerName in PLAYER_INFO) {
            const playerState = PLAYER_INFO[playerName];

            // Only process if player is currently present
            if (playerState.present) {
                // 1. Discard Messages (e.g., "Nigel of Meridar discarded 3 cards")
                if (playerState.cardsDiscarded === null) { // Only if not yet recorded for this hand
                    const discardMatch = text.match(new RegExp(`^${playerName} discarded (\\d+) cards`));
                    if (discardMatch) {
                        playerState.cardsDiscarded = parseInt(discardMatch[1], 10);
                        console.log(`[AI Discard] ${playerName} discarded ${playerState.cardsDiscarded} cards.`);

                        // Update confirmedHandRank based on discard rules
                        switch (playerState.cardsDiscarded) {
                            case 0:
                                playerState.confirmedHandRank = HandStrength.STRAIGHT;
                                if (playerState.currentMood === "1") { // If also happy at Occasion 2
                                    playerState.confirmedHandRank = HandStrength.FLUSH;
                                }
                                break;
                            case 1:
                                playerState.confirmedHandRank = HandStrength.TWO_PAIR;
                                // Specific rule: initial normal, 1 discard, current happy -> Flush/Straight
                                if (playerState.initialMood === "0" && playerState.currentMood === "1") {
                                    playerState.confirmedHandRank = HandStrength.FLUSH;
                                }
                                break;
                            case 2:
                                playerState.confirmedHandRank = HandStrength.THREE_OF_A_KIND;
                                break;
                            case 3:
                                playerState.confirmedHandRank = HandStrength.ONE_PAIR;
                                break;
                        }
                        saveGameState(); // Save state immediately after updating this NPC
                    }
                }

                // 2. Betting Actions (e.g., "Kalandra bets 10 Neopoints.", "Prudella checks.")
                if (!playerState.isFirstActionInBettingRound) { // Only if their first action this round hasn't been recorded
                    const betActionMatch = text.match(new RegExp(`${playerName} (bets|checks|calls|raises)`));
                    if (betActionMatch) {
                        playerState.isFirstActionInBettingRound = true;
                        const actionVerb = betActionMatch[1].toLowerCase();

                        // Passive Monster: Initial happy, then checked.
                        if (actionVerb === "checks" && playersWhoSmiledInitially.has(playerName)) {
                            playerState.checkedAfterInitialHappy = true;
                            playerState.confirmedHandRank = Math.max(playerState.confirmedHandRank || HandStrength.HIGH_CARD, HandStrength.THREE_OF_A_KIND); // Set to at least 3OAK
                            console.log(`[AI Action] Detected PASSIVE MONSTER for ${playerName} (initial happy, then checked)! Confirmed as ${Object.keys(HandStrength).find(k => HandStrength[k] === playerState.confirmedHandRank)}.`);
                        }
                        saveGameState(); // Save state immediately after updating this NPC
                    }
                }
            }
        }
    }
  }


  // --- MAIN SCRIPT LOOP ---
  async function runScriptLoop() {
    console.log("--- Script loop tick ---");
    if (debugMode) currentPendingButton = null;

    loadGameState(); // Load state initially
    await updateAIStates(); // Handles NPC presence, mood, tourney state, and per-hand resets.
    parseGameMessagesForAIUpdates(); // CRITICAL: Parse chat for discards and betting actions immediately after state updates.

    myCurrentNp = getIntValue('td[bgcolor="LightSlateGray"] b');
    currentPotAmount = getIntValue(
      'table[width="540"][height="35"] tbody tr:nth-child(2) td:nth-child(1) b',
    );
    lastBetAmount = getIntValue(
      'table[width="540"][height="35"] tbody tr:nth-child(2) td:nth-child(3) b',
    );

    // CRITICAL: My hand evaluation needs to happen right before discard decision.
    const myCards = await getReliableMyCards(); // Use reliable getter
    if (myCards.length === 5) {
      myHandStrength = evaluateHand(myCards);
      console.log(
        `[My Hand] ${myHandStrength.handName} (High Card: ${getCardRankName(myHandStrength.highCard)})`,
      );
    } else {
      console.warn(`[Game State] Not enough cards (${myCards.length}) to evaluate my hand. Defaulting to UNKNOWN / HIGH_CARD.`);
      myHandStrength = {
        rank: HandStrength.HIGH_CARD,
        highCard: 0,
        pairs: [],
        threeOfAKind: null,
        fourOfAKind: null,
        handName: "UNKNOWN",
      };
    }

    const pageContent = document.body.innerHTML;

    const actions = [
      {
        cond: pageContent.includes("you lost this tournament.") || pageContent.includes("You won the tournament."),
        act: async () => {
          console.log("Main Logic: Tournament ended detected.");
          clearGameState();
          updateProposedActionUI("TOURNAMENT ENDED"); // Update UI
          return (
            (await clickButton("BACK TO WAITING ROOM", "submit", false, "general", 'table[width="540"][height="130"] form input[type="submit"][value="BACK TO WAITING ROOM"]')) ||
            (await clickButton("Back to Waiting Room", "submit", true, "general", 'table[align="center"][width="200"] form input[type="submit"][value="Back to Waiting Room"]')) ||
            (await clickButton("Tournament Level ", "submit", true))
          );
        },
      },
      { cond: q('form input[type="submit"][value^="Tournament Level"]'), act: () => { updateProposedActionUI("SELECT TOURNAMENT"); return clickButton("Tournament Level ", "submit", true); }},
      // CRITICAL FIX: Reset AI state when DEAL button is clicked (new hand starts)
      { cond: q('form input[type="submit"][value="DEAL"]'), act: async () => {
          console.log("[Main Logic] Clicking DEAL. Resetting AI per-hand states.");
          resetAIPlayerHandData(); // Explicitly reset states here.
          updateProposedActionUI("DEAL"); // Update UI
          return await clickButton("DEAL");
      }},
      { cond: q('form input[type="submit"][value="CONTINUE"]'), act: () => { updateProposedActionUI("CONTINUE"); return clickButton("CONTINUE", "submit", false, "continue"); }},
      { cond: q('input[type="submit"][value="DISCARD"]'), act: () => discardStrategy(myHandStrength) },
      {
        cond:
          q('input[type="submit"][value="CHECK"]') ||
          q('input[type="submit"][value="BET"]') ||
          q('input[type="submit"][value="CALL"]') ||
          q('input[type="submit"][value="RAISE"]') ||
          q('input[type="submit"][value="FOLD"]'),
        act: () => bettingStrategy(myHandStrength, currentPotAmount, lastBetAmount, myCurrentNp),
      },
      { cond: q('form input[type="submit"][value="SHOW"]'), act: () => { updateProposedActionUI("SHOW HAND"); return clickButton("SHOW"); }},
    ];

    let actionTaken = false;
    for (const { cond, act } of actions) {
      if (cond) {
        console.log(`Main Logic: Executing action for ${act.name || 'anonymous action'}.`);
        actionTaken = await act();
        if (actionTaken && !debugMode) return;
        break;
      }
    }

    if (!actionTaken) {
      console.log("Main Logic: No immediate action detected. Will re-check soon.");
      updateProposedActionUI("Waiting for Discard..."); // Update UI
    }

    if (!debugMode || !currentPendingButton) {
      setTimeout(runScriptLoop, getRandomDelay());
    } else if (debugMode && currentPendingButton) {
      window._updateNextActionButtonState();
    }
  }

  // --- Initialize Script ---
  loadGameState();
  createUIControls();
  runScriptLoop();
})();
