// Disable no-unused-vars, broken for spread args
/* eslint no-unused-vars: off */
import { contextBridge, ipcRenderer } from 'electron';
import { IpcErrorHandler } from './error';

const electronHandler = {
  learning: {
    request(action: string, data?: Record<string, unknown>): Promise<unknown> {
      const allowed = ['status', 'initialize', 'configure-api', 'import', 'search', 'search-cache', 'python-check',
        'daily-plan:get', 'daily-plan:generate', 'curriculum:get', 'curriculum:configure',
        'attempt:list', 'attempt:get', 'attempt:confirm-verdict', 'github:sync', 'workspace:get'];
      if (!allowed.includes(action)) return Promise.reject(new Error('Unsupported learning action'));
      return ipcRenderer.invoke('lab:request', action, data);
    },
  },
  platform: process.platform,
  ipcRenderer: {
    invoke<Channel extends ElectronChannels>(
      channel: Channel,
      message: MessageTemplate<ChannelToMessage[Channel][Send]>,
    ): ReturnType<ReturnType<typeof IpcErrorHandler<Channel, Electron.IpcMainInvokeEvent>>> {
      return ipcRenderer.invoke(channel, message);
    },
    sendMessage<Channel extends ElectronChannels>(
      channel: Channel,
      message: MessageTemplate<ChannelToMessage[Channel][Send]>,
    ): void {
      ipcRenderer.send(channel, message);
    },
    on<Channel extends ClientChannels>(
      channel: Channel,
      listener: (message: MessageTemplate<ChannelToMessage[Channel][Receive]>) => void | Promise<void>,
    ) {
      const subscription = (
        _event: Electron.IpcRendererEvent,
        message: MessageTemplate<ChannelToMessage[Channel][Receive]>,
      ) => listener(message);

      ipcRenderer.on(channel, subscription);

      return function cleanup() {
        ipcRenderer.removeListener(channel, subscription);
      };
    },
    once(channel: string, func: (...args: unknown[]) => void) {
      ipcRenderer.once(channel, (_event, ...args) => func(...args));
    },
  },
};

contextBridge.exposeInMainWorld('electron', electronHandler);

declare global {
  interface Window {
    electron: {
      learning: (typeof electronHandler)['learning'];
      platform: NodeJS.Platform;
      ipcRenderer: (typeof electronHandler)['ipcRenderer'];
    };
  }
}
