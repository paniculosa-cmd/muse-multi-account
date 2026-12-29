'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('azwa', Object.freeze({
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: value => ipcRenderer.invoke('settings:save', value),
  getSessionStats: () => ipcRenderer.invoke('muse:session-stats'),
  createGroupChat: () => ipcRenderer.invoke('group-chat:create'),
  activateGroupChat: groupChatId => ipcRenderer.invoke('group-chat:activate', groupChatId),
  archiveGroupChat: (groupChatId, archived) => ipcRenderer.invoke('group-chat:archive', { groupChatId, archived }),
  deleteGroupChat: groupChatId => ipcRenderer.invoke('group-chat:delete', groupChatId),
  sendGroupMessage: (prompt, groupChatId) => ipcRenderer.invoke('group-chat:send', { prompt, groupChatId }),
  stopGroupMessage: jobId => ipcRenderer.invoke('group-chat:stop', jobId),
  onGroupChatEvent: callback => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('group-chat:event', listener);
    return () => ipcRenderer.removeListener('group-chat:event', listener);
  },
  onGroupRoomEvent: callback => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('group-chat:room-event', listener);
    return () => ipcRenderer.removeListener('group-chat:room-event', listener);
  },
  refreshTokenData: accountId => ipcRenderer.invoke('muse:refresh-token-data', accountId || null),
  openAccount: id => ipcRenderer.invoke('muse:open-account', id),
  hideMuse: () => ipcRenderer.invoke('muse:hide'),
  setViewBounds: rect => ipcRenderer.send('muse:set-bounds', rect),
  back: () => ipcRenderer.invoke('muse:back'),
  forward: () => ipcRenderer.invoke('muse:forward'),
  reload: () => ipcRenderer.invoke('muse:reload'),
  onMuseStatus: callback => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('muse:status', listener);
    return () => ipcRenderer.removeListener('muse:status', listener);
  }
}));
