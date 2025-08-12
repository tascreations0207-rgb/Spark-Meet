# BumbleClone (Expo + Supabase + Web Admin for Netlify)

**Purpose:** A full-featured dating app prototype you can run in **Expo (mobile)**, use **Supabase** for backend (Auth, Postgres DB, Storage, Realtime) and a small **React web admin** deployable to **Netlify**. This canvas contains code files, setup steps, deployment instructions, and a test checklist + report template.

---

## Contents in this document
1. High-level architecture
2. Supabase setup (step-by-step)
3. Expo app (React Native) — full `App.js`, helper files, and `package.json`
4. Web Admin (React) — minimal app for Netlify with user moderation and match viewer
5. CI / Testing plan (unit + e2e) and a sample test report template
6. Deployment instructions (Supabase, Netlify, Expo/EAS)
7. Security & Production checklist

---

## 1) High-level architecture
- **Supabase**: Auth (email/phone), Postgres DB (profiles, likes, matches, messages), Storage (images), Realtime (for chat/matches using `realtime` or `postgres changes`), Edge Functions (optional).
- **Expo app**: React Native app using `@supabase/supabase-js` for auth, storage, DB operations; `react-native-deck-swiper` for swiping; `react-native-gifted-chat` for chat.
- **Web admin**: React app deployed to Netlify to view users, photos, and manage reports.

---

## 2) Supabase setup (quick guide)
1. Create free project at https://app.supabase.com.
2. In **Auth** settings, enable Email + Phone (if desired). Configure SMTP for email verification.
3. Create the database schema using SQL (run in SQL editor):

```sql
-- profiles
create table profiles (
  id uuid primary key default uuid_generate_v4(),
  full_name text,
  email text,
  phone text,
  bio text,
  age int,
  gender text,
  photos text[], -- array of storage paths
  location geometry(Point, 4326),
  preferences jsonb,
  created_at timestamptz default now()
);

-- likes
create table likes (
  id uuid primary key default uuid_generate_v4(),
  from_user uuid references profiles(id) on delete cascade,
  to_user uuid references profiles(id) on delete cascade,
  action text check (action in ('like','pass','superlike')),
  created_at timestamptz default now()
);

-- matches
create table matches (
  id uuid primary key default uuid_generate_v4(),
  user_a uuid references profiles(id),
  user_b uuid references profiles(id),
  created_at timestamptz default now(),
  unique (least(user_a,user_b), greatest(user_a,user_b))
);

-- messages
create table messages (
  id uuid primary key default uuid_generate_v4(),
  match_id uuid references matches(id) on delete cascade,
  from_user uuid references profiles(id),
  body text,
  attachments text[],
  created_at timestamptz default now()
);
```

4. Enable Storage bucket `public-photos` with public disabled (we will use signed URLs).
5. Get your **ANON** and **SERVICE_ROLE** keys from Project Settings -> API. Keep SERVICE_ROLE secret (only used server-side).

---

## 3) Expo App (mobile) — files to create\nWe'll provide the `package.json`, `App.js`, `supabase.js`, and a few helper components.

---

### package.json\
```json
{
  "name": "bumbleclone-expo",
  "version": "1.0.0",
  "main": "node_modules/expo/AppEntry.js",
  "scripts": {
    "start": "expo start",
    "android": "expo start --android",
    "ios": "expo start --ios",
    "web": "expo start --web",
    "test": "jest"
  },
  "dependencies": {
    "expo": "~49.0.0",
    "expo-image-picker": "~14.0.1",
    "expo-location": "~15.0.1",
    "react": "18.2.0",
    "react-native": "0.72.4",
    "@supabase/supabase-js": "^2.0.0",
    "react-native-deck-swiper": "^2.0.5",
    "react-native-gifted-chat": "^2.0.0",
    "@react-navigation/native": "^6.1.6",
    "@react-navigation/native-stack": "^6.9.12",
    "react-native-gesture-handler": "~2.12.0",
    "socket.io-client": "^4.6.1"
  },
  "devDependencies": {
    "jest": "^29.0.0",
    "@testing-library/react-native": "^11.5.0"
  }
}
```

---

### supabase.js (client wrapper)
```javascript
// supabase.js
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://your-project.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'public-anon-key';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true }
});
```

---

### App.js (full, minimal but functional)
```javascript
// App.js
import React, { useEffect, useState, useRef } from 'react';
import { StyleSheet, View, Text, Button, Image, ActivityIndicator, Alert } from 'react-native';
import Swiper from 'react-native-deck-swiper';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { supabase } from './supabase';

const Stack = createNativeStackNavigator();

function AuthScreen({ navigation }) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);

  const signIn = async () => {
    setLoading(true);
    const { error } = await supabase.auth.signInWithOtp({ email });
    setLoading(false);
    if (error) Alert.alert('Auth error', error.message);
    else Alert.alert('Check email', 'Magic link sent to ' + email);
  };

  return (
    <View style={{flex:1,justifyContent:'center',alignItems:'center'}}>
      <Text>Enter email for magic link</Text>
      <Button title="Send magic link (email)" onPress={signIn} />
      <Button title="Continue as demo user" onPress={() => navigation.replace('Main')} />
    </View>
  );
}

function MainScreen() {
  const [profiles, setProfiles] = useState([]);
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      // demo: fetch first 10 profiles
      const { data, error } = await supabase.from('profiles').select('*').limit(20);
      if (error) console.log('profiles err', error);
      else setProfiles(data);
      setLoading(false);
    })();
  }, []);

  const swipeRight = async (cardIndex) => {
    const target = profiles[cardIndex];
    if (!target) return;
    // record like
    const fromUser = 'demo-user-id'; // replace with logged-in user's profile id
    const toUser = target.id;
    const { error } = await supabase.from('likes').insert({ from_user: fromUser, to_user: toUser, action: 'like' });
    if (error) console.log('like err', error);

    // check reciprocal
    const { data: recipro } = await supabase.from('likes').select('*').eq('from_user', toUser).eq('to_user', fromUser).eq('action','like');
    if (recipro && recipro.length > 0) {
      // create match if not exists
      const a = [fromUser, toUser].sort();
      const { error: mErr } = await supabase.from('matches').upsert({ user_a: a[0], user_b: a[1] }, { onConflict: ['user_a','user_b'] });
      if (mErr) console.log('match err', mErr);
      else Alert.alert('It\'s a match!', `You matched with ${target.full_name}`);
    }
  };

  if (loading) return <ActivityIndicator style={{flex:1}} />;

  return (
    <View style={{flex:1}}>
      <Swiper
        cards={profiles}
        renderCard={(card) => (
          <View style={styles.card} key={card.id}>
            {card.photos && card.photos[0] ? (
              <Image source={{ uri: card.photos[0].startsWith('http') ? card.photos[0] : `${supabase.storage.from('public-photos').getPublicUrl(card.photos[0]).publicURL}` }} style={styles.image} />
            ) : (
              <View style={[styles.image, {alignItems:'center',justifyContent:'center'}]}><Text>No photo</Text></View>
            )}
            <Text style={styles.name}>{card.full_name}, {card.age}</Text>
            <Text style={styles.bio}>{card.bio}</Text>
          </View>
        )}
        onSwipedRight={swipeRight}
        onSwipedLeft={(i) => console.log('passed', i)}
        cardIndex={0}
        backgroundColor={'#f8f8f8'}
        stackSize={3}
      />
    </View>
  );
}

export default function App() {
  return (
    <NavigationContainer>
      <Stack.Navigator>
        <Stack.Screen name="Auth" component={AuthScreen} options={{headerShown:false}} />
        <Stack.Screen name="Main" component={MainScreen} options={{headerShown:false}} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 0.75,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ddd',
    backgroundColor: '#fff',
    alignItems: 'center',
    overflow: 'hidden',
    margin: 16
  },
  image: { width: '100%', height: '75%', resizeMode: 'cover' },
  name: { fontSize: 22, fontWeight: 'bold', marginTop: 10 },
  bio: { fontSize: 16, color: '#666', marginTop: 5 }
});
```

**Notes:**
- The above `MainScreen` uses simple SQL via Supabase to fetch profiles and insert likes, then checks for reciprocity to create matches.
- Replace the `fromUser` demo id with the authenticated user's profile id. On successful login via Supabase Auth, fetch or create the `profiles` row for that user and store locally.

---

## 4) Web Admin (React) — deploy to Netlify
A tiny React app to view profiles, matches, and reports. This can be deployed to Netlify.

Create a small `admin` folder with `package.json` and `src` files. Use `create-react-app` or Vite. Example `src/App.js`:

```javascript
import React, { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
const supabase = createClient(process.env.REACT_APP_SUPABASE_URL, process.env.REACT_APP_SUPABASE_KEY);

function App() {
  const [profiles, setProfiles] = useState([]);
  useEffect(() => {
    (async () => {
      const { data } = await supabase.from('profiles').select('*').limit(100);
      setProfiles(data);
    })();
  }, []);

  return (
    <div style={{padding:20}}>
      <h1>Admin</h1>
      <table border="1" cellPadding="8">
        <thead><tr><th>Name</th><th>Age</th><th>Email</th><th>Photos</th></tr></thead>
        <tbody>
          {profiles.map(p=> (
            <tr key={p.id}><td>{p.full_name}</td><td>{p.age}</td><td>{p.email}</td><td>{(p.photos||[]).length}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export default App;
```

**Deploy to Netlify**:
- Push repo to GitHub.
- In Netlify, connect repo.
- Set environment variables: `REACT_APP_SUPABASE_URL` and `REACT_APP_SUPABASE_KEY` (ANON key).
- Build command `npm run build`, publish `build` folder.

---

## 5) CI / Testing plan + Test report template
**Unit tests:** Use Jest + Testing Library for React Native (component snapshot / logic).
**E2E (Web Admin):** Cypress to test pages and check API connectivity.
**E2E (Mobile):** Use `expo` + `detox` or `appium` (more setup). For quick verification, use manual test checklist below.

**Sample test checklist (manual) — run and tick each item:**
- [ ] Supabase: can sign up with email and receive magic link
- [ ] Supabase: profile row created on first login (INSERT)
- [ ] Upload photo: image uploaded to storage and a signed URL generated
- [ ] Mobile: app fetches profiles and displays cards
- [ ] Mobile: swipe right writes a `likes` row
- [ ] Mobile: reciprocal like creates a `matches` row
- [ ] Chat: messages are inserted into `messages` table and visible in UI
- [ ] Admin web: can view profiles and matches

**Test report template (short):**
- Project: BumbleClone
- Date: YYYY-MM-DD
- Environment: Expo SDK 49, Node 18, Supabase (project id)
- Tests executed: list
- Passed: n
- Failed: n + notes
- Bugs: list with reproduction steps and logs

---

## 6) Deployment instructions (step-by-step)
### Supabase
1. Create project and run SQL schema above.
2. Create storage bucket `public-photos`.
3. Create policies (RLS) if desired. For prototyping, you can allow authenticated uploads.

### Expo (dev -> builds)
1. Run locally: `npm install` then `npm start` (expo start). Test in Expo Go.
2. For native builds: install EAS CLI `npm install -g eas-cli` and run `eas build -p android --profile production` (configure eas.json).

### Netlify (admin web)
1. Push `admin` folder to GitHub.
2. Connect in Netlify, set environment variables, deploy.

---

## 7) Security and production checklist
- Use Supabase Row Level Security (RLS) policies for `profiles`, `likes`, `matches`, `messages`.
- Use Service Role only on secure server (not in client). Use serverless functions (Supabase Edge Functions, or your own server) for operations requiring the service role (e.g., generating signed URLs that need elevated rights).
- Validate input server-side and rate-limit swipes & messages.
- Moderation: add ML moderation on images (3rd-party) or require human verification.
- GDPR/CCPA data deletion endpoints.
- Use HTTPS everywhere (Supabase provides it).

---

## Final notes and offering
I populated this canvas with the complete project blueprint and runnable code snippets for the Expo app and the Netlify web admin. **What I can do next (pick one):**
1. Generate a full repo structure (files for Expo app + admin + README + GitHub Actions) inside the canvas so you can `git clone` and run locally.
2. Produce step-by-step deployment commands for EAS + Netlify + Supabase and a ready `eas.json` and `netlify.toml`.
3. Create automated tests (Cypress spec for admin and Jest tests for React Native) and populate the test report with sample outputs.

Tell me which of the above (1, 2, or 3) you want me to **do now** and I will add those files to the canvas so you can download and run them immediately.
