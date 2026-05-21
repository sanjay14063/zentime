# Firebase Setup Guide for ZenTime

This guide will help you set up Firebase Authentication with Google Sign-In for your ZenTime app.

## Step 1: Create a Firebase Project

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Click "Create a project" or "Add project"
3. Enter a project name (e.g., "zentime-app")
4. Choose whether to enable Google Analytics (optional)
5. Click "Create project"

## Step 2: Enable Authentication

1. In your Firebase project console, click on "Authentication" in the left sidebar
2. Click "Get started"
3. Go to the "Sign-in method" tab
4. Click on "Google" in the list of providers
5. Click "Enable"
6. Add your support email
7. Click "Save"

## Step 3: Get Your Firebase Configuration

1. In the Firebase console, click on the gear icon (⚙️) next to "Project Overview"
2. Select "Project settings"
3. Scroll down to the "Your apps" section
4. Click the web icon (</>)
5. Register your app with a nickname (e.g., "ZenTime Web")
6. Copy the Firebase configuration object

## Step 4: Update Your Firebase Configuration

1. Open `src/firebase/config.js`
2. Replace the placeholder configuration with your actual Firebase config:

```javascript
const firebaseConfig = {
  apiKey: "your-actual-api-key",
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project-id.appspot.com",
  messagingSenderId: "your-messaging-sender-id",
  appId: "your-app-id"
};
```

## Step 5: Configure Authorized Domains

1. In Firebase Console, go to Authentication > Settings
2. Scroll down to "Authorized domains"
3. Add your domain (for development, add `localhost`)

## Step 6: Test the Integration

1. Start your development server: `npm run dev`
2. Open your app in the browser
3. You should see the login screen
4. Click "Continue with Google" to test the authentication

## Features Included

✅ **Google Sign-In**: Users can sign in with their Google accounts
✅ **User Profile**: Displays user name, email, and profile picture
✅ **Logout Functionality**: Users can sign out from the profile dropdown
✅ **Protected Routes**: App content is only accessible to authenticated users
✅ **Loading States**: Smooth loading animations during authentication
✅ **Error Handling**: Proper error messages for authentication failures

## Security Features

- **Firebase Security Rules**: Configure Firestore security rules to protect user data
- **Authentication State**: Automatic session management
- **Secure Token Handling**: Firebase handles JWT tokens securely

## Next Steps

1. **Firestore Integration**: Set up Firestore to store user data (tasks, pomodoro stats, etc.)
2. **Security Rules**: Configure Firestore security rules
3. **Data Sync**: Implement real-time data synchronization
4. **Offline Support**: Add offline capabilities with Firebase

## Troubleshooting

### Common Issues:

1. **"Firebase: Error (auth/popup-closed-by-user)"**
   - This is normal when users close the popup
   - Handle gracefully in your error handling

2. **"Firebase: Error (auth/unauthorized-domain)"**
   - Add your domain to authorized domains in Firebase Console

3. **"Firebase: Error (auth/network-request-failed)"**
   - Check your internet connection
   - Verify Firebase configuration

### Development Tips:

- Use `localhost` for local development
- Test on different browsers
- Check browser console for detailed error messages
- Use Firebase Emulator for local development (optional)

## Additional Resources

- [Firebase Documentation](https://firebase.google.com/docs)
- [Firebase Authentication Guide](https://firebase.google.com/docs/auth)
- [Firebase Security Rules](https://firebase.google.com/docs/rules)


