// frontend/admin/admin.js
// Aion Classic Web Port — Modular Administrative Dashboard Orchestrator

import { adminApiMethods } from './modules/AdminApiClient.js';
import { adminTablesMethods } from './modules/AdminTablesView.js';
import { adminSettingsMethods } from './modules/AdminSettingsView.js';

class AdminDashboard {
  constructor() {
    this.activeTab = 'tab-overview';
    this.analyticsHistory = [];

    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token');
    if (urlToken) {
      localStorage.setItem('aion_admin_token', urlToken);
    }

    this.state = {
      isOnline: false,
      cpu: 0,
      ramMb: 0,
      activeSessions: 0,
      queueCount: 0,
      maxPlayers: 100,
      stateName: 'STOPPED',
      detailedSessions: [],
      workers: []
    };

    this.initElements();
    this.bindEvents();
    this.startTelemetryLoop();

    const hash = window.location.hash.replace('#', '');
    if (hash && document.getElementById(hash)) {
      this.switchTab(hash);
    }
  }


  initElements() {
    this.dockNav = document.getElementById('dock-nav');
    this.btnToggle = document.getElementById('btn-toggle-server');
    this.btnRestart = document.getElementById('btn-restart-server');
    this.overviewToggle = document.getElementById('overview-toggle-switch');
    this.badgeStatus = document.getElementById('badge-server-status');

    // Overview elements
    this.valCpu = document.getElementById('val-cpu');
    this.barCpu = document.getElementById('bar-cpu');
    this.valRam = document.getElementById('val-ram');
    this.barRam = document.getElementById('bar-ram');
    this.valPlayers = document.getElementById('val-players');
    this.barPlayers = document.getElementById('bar-players');
    this.valNet = document.getElementById('val-net');
    this.barNet = document.getElementById('bar-net');

    this.lblState = document.getElementById('lbl-state');
    this.lblMaxPlayers = document.getElementById('lbl-max-players');
    this.lblSlotsFree = document.getElementById('lbl-slots-free');
    this.lblQueueCount = document.getElementById('lbl-queue-count');
    this.lblGeoipStatus = document.getElementById('lbl-geoip-status');
    this.lblExtAccess = document.getElementById('lbl-ext-access');
    this.lblUptime = document.getElementById('lbl-uptime');
    this.lblPreloading = document.getElementById('lbl-preloading');
    this.dockBadgePlayers = document.getElementById('dock-badge-players');
    this.dockBadgeQueue = document.getElementById('dock-badge-queue');

    // Tables & Logs
    this.tbodyPlayers = document.getElementById('tbody-players');
    this.tbodyQueue = document.getElementById('tbody-queue');
    this.tbodyProcesses = document.getElementById('tbody-processes');
    this.terminalLogs = document.getElementById('terminal-logs');
    this.selectLogFilter = document.getElementById('select-log-filter');
    this.btnClearLogs = document.getElementById('btn-clear-logs');
    this.settingsContainer = document.getElementById('settings-fields-container');
    this.btnSaveSettings = document.getElementById('btn-save-settings');
  }

  bindEvents() {
    // Dock tab switching
    this.dockNav.querySelectorAll('.dock-item').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        this.switchTab(targetTab);
      });
    });

    // Toggle server buttons
    if (this.btnToggle) {
      this.btnToggle.addEventListener('click', () => this.toggleServer());
    }
    if (this.overviewToggle) {
      this.overviewToggle.addEventListener('click', () => this.toggleServer());
    }
    if (this.btnRestart) {
      this.btnRestart.addEventListener('click', () => this.restartServer());
    }

    // Logs filter & clear
    if (this.btnClearLogs) {
      this.btnClearLogs.addEventListener('click', () => {
        this.terminalLogs.innerHTML = '';
      });
    }

    // Settings save
    if (this.btnSaveSettings) {
      this.btnSaveSettings.addEventListener('click', () => this.saveSettings());
    }
  }

  switchTab(tabId) {
    this.activeTab = tabId;
    this.dockNav.querySelectorAll('.dock-item').forEach(b => {
      b.classList.toggle('active', b.getAttribute('data-tab') === tabId);
    });
    document.querySelectorAll('.view-panel').forEach(p => {
      p.classList.toggle('active', p.id === tabId);
    });

    if (tabId === 'tab-overview' || tabId === 'tab-settings' || tabId === 'tab-network' || tabId === 'tab-security') {
      this.loadSettingsForm(tabId === 'tab-settings');
    }
  }


  startTelemetryLoop() {
    this.fetchTelemetry();
    this.loadSettingsForm(false);
    setInterval(() => {
      if (!document.hidden) {
        this.fetchTelemetry();
      }
    }, 2000);
    setInterval(() => {
      if (!document.hidden && this.activeTab === 'tab-logs') {
        this.fetchLogs();
      }
    }, 3000);
  }
}

Object.assign(AdminDashboard.prototype, adminApiMethods, adminTablesMethods, adminSettingsMethods);

window.adminDashboard = new AdminDashboard();
