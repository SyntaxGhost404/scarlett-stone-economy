// Jobs for /work. `requiredShifts` = total shifts needed to apply, `dailyShifts` = shifts per day to avoid being fired,
// `cooldown` = minutes between shifts, `multiplier` = coin multiplier bonus (%) while employed.
// `words` feed the "Unscramble" shift minigame.

export const jobs = [
    { id: 'chat_moderator', name: 'Chat Moderator', emoji: '🛡️', requiredShifts: 0, dailyShifts: 0, cooldown: 40, salary: 85_000, multiplier: 1, words: ['banhammer', 'warning', 'slowmode', 'rules', 'report'] },
    { id: 'babysitter', name: 'Babysitter', emoji: '🍼', requiredShifts: 0, dailyShifts: 0, cooldown: 40, salary: 90_000, multiplier: 2, words: ['bedtime', 'stroller', 'diaper', 'lullaby', 'crayon'] },
    { id: 'fast_food', name: 'Fast Food Worker', emoji: '🍔', requiredShifts: 0, dailyShifts: 1, cooldown: 43, salary: 100_000, multiplier: 3, words: ['burger', 'fryer', 'milkshake', 'pickle', 'drivethru'] },
    { id: 'house_sitter', name: 'House Sitter', emoji: '🏠', requiredShifts: 0, dailyShifts: 1, cooldown: 43, salary: 110_000, multiplier: 4, words: ['plants', 'mailbox', 'alarm', 'keys', 'goldfish'] },
    { id: 'dog_walker', name: 'Dog Walker', emoji: '🐕', requiredShifts: 20, dailyShifts: 2, cooldown: 46, salary: 115_000, multiplier: 5, words: ['leash', 'fetch', 'poodle', 'treats', 'squirrel'] },
    { id: 'tutor', name: 'Tutor', emoji: '📚', requiredShifts: 20, dailyShifts: 2, cooldown: 46, salary: 125_000, multiplier: 6, words: ['algebra', 'essay', 'grammar', 'homework', 'flashcard'] },
    { id: 'livestreamer', name: 'Livestreamer', emoji: '🎮', requiredShifts: 30, dailyShifts: 3, cooldown: 49, salary: 130_000, multiplier: 7, words: ['webcam', 'donation', 'chatbox', 'overlay', 'subscriber'] },
    { id: 'video_creator', name: 'Video Creator', emoji: '📹', requiredShifts: 30, dailyShifts: 3, cooldown: 49, salary: 140_000, multiplier: 8, words: ['thumbnail', 'editing', 'sponsor', 'upload', 'algorithm'] },
    { id: 'pro_gamer', name: 'Professional Gamer', emoji: '🕹️', requiredShifts: 30, dailyShifts: 3, cooldown: 49, salary: 150_000, multiplier: 9, words: ['headset', 'tournament', 'keyboard', 'respawn', 'victory'] },
    { id: 'influencer', name: 'Influencer', emoji: '📱', requiredShifts: 30, dailyShifts: 3, cooldown: 49, salary: 175_000, multiplier: 10, words: ['selfie', 'hashtag', 'filter', 'followers', 'brand'] },
    { id: 'developer', name: 'Developer', emoji: '💻', requiredShifts: 40, dailyShifts: 3, cooldown: 49, salary: 175_000, multiplier: 11, words: ['compiler', 'database', 'function', 'debugger', 'variable'] },
    { id: 'professor', name: 'Professor', emoji: '🍎', requiredShifts: 50, dailyShifts: 3, cooldown: 49, salary: 180_000, multiplier: 12, words: ['lecture', 'thesis', 'campus', 'syllabus', 'research'] },
    { id: 'nurse', name: 'Nurse', emoji: '🏥', requiredShifts: 60, dailyShifts: 3, cooldown: 49, salary: 190_000, multiplier: 13, words: ['bandage', 'patient', 'syringe', 'clipboard', 'vitals'] },
    { id: 'doctor', name: 'Doctor', emoji: '🩺', requiredShifts: 80, dailyShifts: 3, cooldown: 49, salary: 200_000, multiplier: 14, words: ['diagnosis', 'surgery', 'stethoscope', 'clinic', 'prescription'] },
    { id: 'musician', name: 'Musician', emoji: '🎵', requiredShifts: 85, dailyShifts: 3, cooldown: 49, salary: 205_000, multiplier: 15, words: ['melody', 'guitar', 'encore', 'rhythm', 'concert'] },
    { id: 'actor', name: 'Actor', emoji: '🎬', requiredShifts: 100, dailyShifts: 4, cooldown: 52, salary: 210_000, multiplier: 16, words: ['audition', 'script', 'premiere', 'costume', 'director'] },
    { id: 'scientist', name: 'Scientist', emoji: '🔬', requiredShifts: 120, dailyShifts: 4, cooldown: 52, salary: 215_000, multiplier: 17, words: ['molecule', 'experiment', 'telescope', 'formula', 'laboratory'] },
    { id: 'astronaut', name: 'Astronaut', emoji: '🚀', requiredShifts: 150, dailyShifts: 4, cooldown: 52, salary: 220_000, multiplier: 18, words: ['orbit', 'gravity', 'spacesuit', 'launch', 'asteroid'] },
    { id: 'president', name: 'President', emoji: '🏛️', requiredShifts: 175, dailyShifts: 5, cooldown: 55, salary: 225_000, multiplier: 19, words: ['election', 'speech', 'cabinet', 'treaty', 'policy'] },
    { id: 'deity', name: 'Deity', emoji: '☁️', requiredShifts: 185, dailyShifts: 5, cooldown: 55, salary: 230_000, multiplier: 20, words: ['miracle', 'heavens', 'thunder', 'creation', 'prophecy'] },
];
