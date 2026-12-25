let ablyClient = null;
let activeGame = null;
let gameChannel = null;
let myClientId = null;
let myDisplayName = null;
let myPhotoURL = null;
let onMessage = null;
let onStatusChange = null;
let lobbyChannel = null;
let onLobbyChange = null;
let inLobbyPresence = false;
const peerTimers = new Map();

window.addEventListener('pagehide', () => {
  leaveGame();
  leaveLobby();
});

function cleanupChannel(channel, shouldLeave) {
  if (shouldLeave) channel.presence.leave().catch(() => {});
  channel.unsubscribe?.();
  channel.presence.unsubscribe();
}

export async function enterLobby(client, game, memberData, lobbyCallback) {
  if (lobbyChannel) leaveLobby();
  ablyClient = client;
  activeGame = game;
  const targetLobby = ablyClient.channels.get(`${game}:lobby`);
  lobbyChannel = targetLobby;
  onLobbyChange = lobbyCallback;
  inLobbyPresence = Boolean(memberData);

  await targetLobby.attach();
  if (lobbyChannel !== targetLobby) return cleanupChannel(targetLobby, false);

  await targetLobby.presence.subscribe(syncLobbyMembers);
  if (lobbyChannel !== targetLobby) return cleanupChannel(targetLobby, false);

  if (memberData) {
    await targetLobby.presence.enter(memberData);
    if (lobbyChannel !== targetLobby) return cleanupChannel(targetLobby, true);
  }

  await syncLobbyMembers();
}

export async function updateLobbyMember(memberData) {
  if (!lobbyChannel || !inLobbyPresence) return false;
  return lobbyChannel.presence.update(memberData).then(() => true, () => false);
}

export function leaveLobby() {
  if (!lobbyChannel) return;
  const currentLobby = lobbyChannel;
  const shouldLeave = inLobbyPresence;
  lobbyChannel = null;
  onLobbyChange = null;
  inLobbyPresence = false;
  if (!gameChannel) {
    ablyClient = null;
    activeGame = null;
  }
  cleanupChannel(currentLobby, shouldLeave);
}

async function syncLobbyMembers() {
  if (!lobbyChannel) return;
  try {
    const members = await lobbyChannel.presence.get();
    if (!lobbyChannel) return;
    onLobbyChange?.(
      members
        .filter((m) => m.data)
        .map((m) => ({
          ...m.data,
          clientId: m.clientId
        }))
    );
  } catch {}
}

export async function enterGame(
  client,
  game,
  matchId,
  displayName,
  photoURL,
  messageCallback,
  statusCallback
) {
  if (gameChannel) leaveGame();
  ablyClient = client;
  activeGame = game;
  const targetChannel = ablyClient.channels.get(`${game}:${matchId}`, {
    params: { echo: 'false' }
  });
  gameChannel = targetChannel;
  myDisplayName = displayName;
  myPhotoURL = photoURL || null;
  onMessage = messageCallback;
  onStatusChange = statusCallback;

  await targetChannel.attach();
  if (gameChannel !== targetChannel) return cleanupChannel(targetChannel, false);

  await targetChannel.presence.subscribe('leave', handlePresenceLeave);
  await targetChannel.presence.subscribe(['enter', 'present', 'update'], handlePresenceEnter);
  await targetChannel.subscribe(handleMessage);
  if (gameChannel !== targetChannel) return cleanupChannel(targetChannel, false);

  ablyClient.connection.on(handleConnectionChange);
  await targetChannel.presence.enter({
    displayName: myDisplayName,
    photoURL: myPhotoURL
  });
  if (gameChannel !== targetChannel) return cleanupChannel(targetChannel, true);

  myClientId = ablyClient.auth.clientId;
}

export async function publish(data) {
  if (!gameChannel || data === undefined) return false;
  return gameChannel.publish('game', data).then(() => true, () => false);
}

export function leaveGame() {
  if (!gameChannel) return;
  const currentGame = gameChannel;
  const leavingName = myDisplayName;
  gameChannel = null;
  myClientId = null;
  myDisplayName = null;
  myPhotoURL = null;
  for (const timer of peerTimers.values()) clearTimeout(timer);
  peerTimers.clear();
  ablyClient?.connection.off(handleConnectionChange);
  if (!lobbyChannel) {
    ablyClient = null;
    activeGame = null;
  }
  onMessage = null;
  onStatusChange = null;
  currentGame.publish('leave', { displayName: leavingName }).catch(() => {});
  cleanupChannel(currentGame, true);
}

function endGame(reason) {
  const notify = onStatusChange;
  leaveGame();
  notify?.(reason, true);
}

function handleConnectionChange(stateChange) {
  if (!gameChannel) return;
  const state = stateChange.current;
  if (state === 'disconnected') onStatusChange?.('Reconnecting...');
  else if (state === 'connected') onStatusChange?.('Connected');
  else if (state === 'suspended' || state === 'failed' || state === 'closed') {
    endGame('Your connection was lost for more than 2 minutes.');
  }
}

function handlePresenceLeave(member) {
  const peerId = member.clientId;
  if (!gameChannel || !peerId || peerId === myClientId) return;
  const name = member.data?.displayName || peerId;
  onStatusChange?.(`${name} disconnected. Waiting up to 2 minutes...`);
  peerTimers.set(
    peerId,
    setTimeout(() => {
      endGame(`${name} disconnected for more than 2 minutes.`);
    }, 120_000)
  );
}

function handlePresenceEnter(member) {
  if (!gameChannel) return;
  const peerId = member.clientId;
  const timer = peerTimers.get(peerId);
  if (!timer) return;
  clearTimeout(timer);
  peerTimers.delete(peerId);
  onStatusChange?.(`${member.data?.displayName || peerId} reconnected.`);
}

function handleMessage(msg) {
  if (!gameChannel) return;
  if (msg.name === 'leave') {
    const peerId = msg.clientId;
    if (!peerId || peerId === myClientId) return;
    endGame(`${msg.data?.displayName || peerId} left the game.`);
    return;
  }
  if (msg.name === 'game') {
    onMessage?.(msg.data, msg.clientId);
  }
}
