import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const projectId = String(firebaseConfig.projectId || '').trim();
if (!projectId || projectId === 'remixed-project-id') {
  throw new Error('Firebase Admin SDK is not configured with a valid projectId.');
}

const adminApp = getApps().length > 0 ? getApp() : initializeApp({ projectId });

export const adminAuth = getAuth(adminApp);
