import { bootstrapCarSettingsBackup } from '../services/carSettingsBackup';

// Synchronous startup side-effect: restores backed-up car settings before any store reads localStorage.
bootstrapCarSettingsBackup();
