// frontend/js/net/protocol/ChatServerClient.js
// Dedicated ChatServer WS connection, token auth, and channel messaging.

export const chatServerClientMethods = {
  sendChatAuth() {
    if (this.phase !== 'IN_WORLD' || !this.wasm?.gameBuildChatAuth) return false;
    const objId = Number(this.selectedChar?.objectId || this.playerStats?.objectId || 0) >>> 0;
    return this._sendFrame(this.wasm.gameBuildChatAuth(objId));
  },

  disconnectChatServer() {
    if (this._chatPingTimer) {
      clearInterval(this._chatPingTimer);
      this._chatPingTimer = null;
    }
    if (this.chatWs) {
      try { this.chatWs.close(); } catch {}
      this.chatWs = null;
    }
    this.chatPhase = 'DISCONNECTED';
  },

  connectChatServer(tokenBytes = null) {
    if (tokenBytes) this.chatTokenBytes = tokenBytes;
    if (!this.wasm?.initialized || !this.chatTokenBytes) return false;
    this.disconnectChatServer();
    const url = this._buildWsUrl('chat', this.chatHost, this.chatPort);
    this.chatPhase = 'CHAT_CONNECTING';
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.chatWs = ws;
    let rxBuf = new Uint8Array(0);

    ws.onopen = () => {
      if (this.chatWs !== ws) return;
      this.chatPhase = 'CHAT_HANDSHAKE';
      const ini = this.wasm.netChatBuildIni?.();
      if (ini?.byteLength) ws.send(ini);
    };

    ws.onmessage = (evt) => {
      if (this.chatWs !== ws) return;
      const chunk = new Uint8Array(evt.data);
      const merged = new Uint8Array(rxBuf.length + chunk.length);
      merged.set(rxBuf, 0);
      merged.set(chunk, rxBuf.length);
      rxBuf = merged;
      while (rxBuf.length >= 2) {
        const frameLen = rxBuf[0] | (rxBuf[1] << 8);
        if (frameLen < 3) { rxBuf = new Uint8Array(0); break; }
        if (rxBuf.length < frameLen) break;
        const body = rxBuf.subarray(2, frameLen);
        rxBuf = rxBuf.subarray(frameLen);
        const ev = this.wasm.netChatDecryptPacket?.(body);
        if (ev) this._handleChatServerEvent(ev);
      }
    };

    ws.onclose = () => {
      if (this.chatWs === ws) this.disconnectChatServer();
    };
    return true;
  },

  _handleChatServerEvent(ev) {
    if (!ev) return;
    if (ev.type === 'SM_CHAT_INI') {
      const gsId = Number(this.selectedServer?.id || 1) & 0xFF;
      const pid = Number(this.selectedChar?.objectId || 0) >>> 0;
      const name = this.selectedChar?.name || '';
      const acc = this.credentials?.username || '';
      const ident = `${name}@${gsId}.AION`;
      const frame = this.wasm.netChatBuildSignatureLogin?.(gsId, pid, ident, acc, this.chatTokenBytes);
      if (frame?.byteLength && this.chatWs?.readyState === 1) this.chatWs.send(frame);
    } else if (ev.type === 'SM_PLAYER_AUTH_RESPONSE') {
      this.chatPhase = 'CHAT_AUTHED';
      if (this._chatPingTimer) clearInterval(this._chatPingTimer);
      this._chatPingTimer = setInterval(() => {
        if (this.chatWs?.readyState === 1 && this.wasm?.netChatBuildPing) {
          this.chatWs.send(this.wasm.netChatBuildPing());
        }
      }, 30000);
      if (this._chatPingTimer.unref) this._chatPingTimer.unref();
      this.onChatChannelUpdate({ type: 'AUTHED', channels: this.chatChannels });
    } else if (ev.type === 'SM_CHANNEL_RESPONSE') {
      this.chatChannels.set(Number(ev.channelId), { channelId: Number(ev.channelId), requestId: ev.requestId });
      this.onChatChannelUpdate({ type: 'JOINED', channelId: ev.channelId, channels: this.chatChannels });
    } else if (ev.type === 'SM_CHANNEL_CHATTING') {
      this.onChatMessage({
        chatType: 18,
        channelId: ev.channelId,
        senderObjectId: ev.senderClientId || 0,
        senderName: ev.senderName || '',
        message: this.wasm.fixupText(ev.text || '')
      });
    }
  },

  joinChatChannel(channelIdentifier) {
    if (this.chatWs?.readyState !== 1 || !this.wasm?.netChatBuildJoinChannel) return false;
    const reqId = (this._chatReqSeq++) >>> 0;
    const frame = this.wasm.netChatBuildJoinChannel(reqId, String(channelIdentifier || ''));
    if (!frame?.byteLength) return false;
    this.chatWs.send(frame);
    return true;
  },

  sendChannelChatMessage(channelId, text) {
    if (this.chatWs?.readyState !== 1 || !this.wasm?.netChatBuildChannelMessage || !text) return false;
    const frame = this.wasm.netChatBuildChannelMessage(channelId >>> 0, String(text));
    if (!frame?.byteLength) return false;
    this.chatWs.send(frame);
    return true;
  }

};
