import type { LanguageCode } from './types.ts';

export const TRANSLATIONS: Record<
  LanguageCode,
  {
    tagline: string;
    playNow: string;
    startPlaying: string;
    signIn: string;
    dashboard: string;
    games: string;
    multiplayer: string;
    leaderboards: string;
    tournaments: string;
    dailyChallenge: string;
    friends: string;
    profile: string;
    rewards: string;
    plans: string;
    settings: string;
    admin: string;
    quickPlay: string;
    soloMode: string;
    rankedMatch: string;
    sparringMatch: string;
    playAgain: string;
    backToLibrary: string;
    streakLabel: string;
    ratingLabel: string;
    levelLabel: string;
  }
> = {
  en: {
    tagline: 'Think Fast. Play Smart. Level Up.',
    playNow: 'Play Now',
    startPlaying: 'Start Playing',
    signIn: 'Sign In',
    dashboard: 'Home',
    games: 'Games',
    multiplayer: '1v1 Arena',
    leaderboards: 'Rankings',
    tournaments: 'Tournaments',
    dailyChallenge: 'Daily',
    friends: 'Friends',
    profile: 'Profile',
    rewards: 'Rewards',
    plans: 'Plans',
    settings: 'Settings',
    admin: 'Admin',
    quickPlay: 'Quick Play',
    soloMode: 'Solo Drill',
    rankedMatch: 'Find 1v1 Match',
    sparringMatch: 'Sparring Bot',
    playAgain: 'Play Again',
    backToLibrary: 'Game Library',
    streakLabel: 'Streak',
    ratingLabel: 'Elo Rating',
    levelLabel: 'Level',
  },
  hi: {
    tagline: 'तेज़ सोचें। स्मार्ट खेलें। लेवल अप करें।',
    playNow: 'अभी खेलें',
    startPlaying: 'खेलना शुरू करें',
    signIn: 'साइन इन',
    dashboard: 'होम',
    games: 'गेम्स',
    multiplayer: '1v1 अरीना',
    leaderboards: 'रैंकिंग',
    tournaments: 'टूर्नामेंट',
    dailyChallenge: 'दैनिक',
    friends: 'दोस्त',
    profile: 'प्रोफ़ाइल',
    rewards: 'रिवॉर्ड्स',
    plans: 'प्लान्स',
    settings: 'सेटिंग्स',
    admin: 'एडमिन',
    quickPlay: 'क्विक प्ले',
    soloMode: 'सोलो अभ्यास',
    rankedMatch: '1v1 मैच खोजें',
    sparringMatch: 'अभ्यास बॉट',
    playAgain: 'फिर से खेलें',
    backToLibrary: 'गेम लाइब्रेरी',
    streakLabel: 'स्ट्रीक',
    ratingLabel: 'एलो रेटिंग',
    levelLabel: 'लेवल',
  },
  bn: {
    tagline: 'দ্রুত ভাবুন। স্মার্ট খেলুন। লেভেল আপ করুন।',
    playNow: 'এখনই খেলুন',
    startPlaying: 'খেলা শুরু করুন',
    signIn: 'সাইন ইন',
    dashboard: 'হোম',
    games: 'গেমস',
    multiplayer: '1v1 অ্যারেনা',
    leaderboards: 'র‍্যাংকিং',
    tournaments: 'টুর্নামেন্ট',
    dailyChallenge: 'দৈনিক',
    friends: 'বন্ধুরা',
    profile: 'প্রোফাইল',
    rewards: 'রিওয়ার্ডস',
    plans: 'প্ল্যানস',
    settings: 'সেটিংস',
    admin: 'অ্যাডমিন',
    quickPlay: 'কুইক প্লে',
    soloMode: 'সোলো অনুশীলন',
    rankedMatch: '1v1 ম্যাচ খুঁজুন',
    sparringMatch: 'প্র্যাকটিস বট',
    playAgain: 'আবার খেলুন',
    backToLibrary: 'গেম লাইব্রেরি',
    streakLabel: 'স্ট্রিক',
    ratingLabel: 'ইলো রেটিং',
    levelLabel: 'লেভেল',
  },
};

export function t(lang: LanguageCode) {
  return TRANSLATIONS[lang] ?? TRANSLATIONS.en;
}
