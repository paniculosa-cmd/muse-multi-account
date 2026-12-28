'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('azwa', Object.freeze({
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: value => ipcRenderer.invoke('settings:save', value),
  getSessionStats: () => ipcRenderer.invoke('muse:session-stats'),
  previewTeam: payload => ipcRenderer.invoke('ai-team:preview', payload),
  startTeamJob: payload => ipcRenderer.invoke('ai-team:start', payload),
  stopTeamJob: jobId => ipcRenderer.invoke('ai-team:stop', jobId),
  onTeamEvent: callback => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('ai-team:event', listener);
    return () => ipcRenderer.removeListener('ai-team:event', listener);
  },
  getUnifiedChats: () => ipcRenderer.invoke('muse:unified-chats'),
  openChat: (accountId, url) => ipcRenderer.invoke('muse:open-chat', { accountId, url }),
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
