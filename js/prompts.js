// A nudge for an empty page. One per day, the same all day.
import { fromKey } from './ui.js';

const PROMPTS = [
  'What made you smile today?', 'What do you want to remember about today?', 'Who did you talk to, and what stayed with you?',
  'What is on your mind right now?', 'What was the best thing you ate?', 'What did you learn today?',
  'What are you looking forward to?', 'What would you do again tomorrow?', 'What felt harder than it should have?',
  'What are you grateful for tonight?', 'Describe the view from where you are sitting.', 'What did you put off, and why?',
  'What song has been in your head?', 'What surprised you today?', 'Who do you miss?',
  'What did you do just for yourself?', 'What would you tell yourself a year ago?', 'When did you feel most like yourself?',
  'What are you worried about, and how likely is it?', 'What did someone do that you want to thank them for?', 'What did the air smell like today?',
  'What small thing went right?', 'What would make tomorrow a good day?', 'What are you proud of this week?',
  'What did you change your mind about?', 'What place would you go to right now?', 'What made you laugh?',
  'What do you need more of?', 'What can you let go of?', 'What was the quietest part of the day?', 'What are you reading, watching or playing?',
];

export const promptFor = (key) => PROMPTS[Math.round(fromKey(key).getTime() / 864e5) % PROMPTS.length];
