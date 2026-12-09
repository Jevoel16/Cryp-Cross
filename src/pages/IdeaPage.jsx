import { Link } from 'react-router-dom';
import SectionWrapper from '../components/SectionWrapper';
import { AtbashDemo, CaesarDemo, PlainClue, VigenereDemo } from '../components/CipherDemos';
import usePageMeta from '../usePageMeta';

const RULES = [
  'A new puzzle at midnight, the same grid and cipher for everyone.',
  'Check marks each clue right or wrong. It never shows an answer.',
  'Signed in, the server times your solve from the moment you open the puzzle. The fastest times make the leaderboard.',
  "As a guest you can play, check and submit, but your time isn't ranked.",
  'Solve on back-to-back days to build a streak. Past days stay in the archive with their answers.',
];

export default function IdeaPage() {
  usePageMeta({
    title: 'How It Works',
    description:
      'How Cryp-Cross works: a daily generated crossword whose clues are encrypted with Caesar, Atbash or Vigenère ciphers, with accounts, streaks and a leaderboard.',
    path: '/idea',
  });
  return (
    <SectionWrapper title="How It Works" className="how-page">
      <p className="lead">
        Crosswords test vocabulary; ciphers test pattern spotting. In Cryp-Cross every clue is locked with the
        day&apos;s cipher, so you decode it before you can answer it.
      </p>

      <section aria-labelledby="locks-title">
        <h2 id="locks-title">One clue, three locks</h2>
        <PlainClue />
        <div className="cipher-demos">
          <CaesarDemo />
          <AtbashDemo />
          <VigenereDemo />
        </div>
      </section>

      <section aria-labelledby="rules-title">
        <h2 id="rules-title">The rules</h2>
        <ol className="rule-list">
          {RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ol>
      </section>

      <p className="how-cta">
        <Link to="/play" className="primary-btn">
          Play today&apos;s puzzle
        </Link>
      </p>
    </SectionWrapper>
  );
}
