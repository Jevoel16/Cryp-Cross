import { Link } from 'react-router-dom';
import SectionWrapper from '../components/SectionWrapper';
import usePageMeta from '../usePageMeta';

const EMAIL = 'sprucetrap16@gmail.com';

// Everything the site keeps in a browser. Update it with the code that writes the key.
const BROWSER_STORAGE = [
  {
    name: '__Host-cc.sid',
    kind: 'Cookie',
    purpose: 'Keeps you signed in. While you sign in, it also ties the answer from GitHub or Google to your browser.',
    lasts:
      '14 days after your last visit, and you are signed out 30 days after signing in at the latest. 10 minutes if you start signing in but never finish. Logging out removes it.',
  },
  {
    name: 'cc:grid:<date>',
    kind: 'Local storage',
    purpose: "The letters you typed in that day's puzzle, so a refresh doesn't lose them.",
    lasts: 'Until you clear the grid, log out, or open Play on a later day.',
  },
  {
    name: 'cc:guest:<date>',
    kind: 'Local storage',
    purpose: 'The start and finish time of your solve when you play as a guest.',
    lasts: 'Until you log out, or open Play on a later day.',
  },
  {
    name: 'theme',
    kind: 'Local storage',
    purpose: 'Light or Dark, saved only after you pick one.',
    lasts: 'Until you pick System or clear your browser data.',
  },
];

export default function PrivacyPage() {
  usePageMeta({
    title: 'Privacy',
    description:
      'What Cryp-Cross stores about players, what the leaderboard shows, every cookie and storage key it uses, and how to have your data deleted.',
    path: '/privacy',
  });
  return (
    <SectionWrapper title="Privacy">
      <p>Last updated on 23 December 2026.</p>
      <article>
        <h2>Who runs this site</h2>
        <p>
          I&apos;m Sprucetrap, and I build and run Cryp-Cross on my own. For anything about your data, email{' '}
          <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.
        </p>
      </article>
      <article>
        <h2>What is stored about you</h2>
        <p>If you play as a guest, your letters and time stay in your browser. If you sign in, the server stores:</p>
        <ul>
          <li>your username, and the ID number of each GitHub or Google account you connect</li>
          <li>a hash of your password, if you set one (the password itself is never stored)</li>
          <li>for each puzzle you open: your letters, when you started and finished, and how often you used Check</li>
          <li>your sessions: who is signed in, since when, and whether by password or by GitHub or Google</li>
        </ul>
        <p>
          This is what the game needs to give you an account, time your solves and count your streak. The site
          doesn&apos;t ask for your email address.
        </p>
        <p>
          To stop password guessing and floods of requests, the server also counts requests per IP address and failed
          logins per username. I rely on my legitimate interest in keeping the site safe for that.
        </p>
      </article>
      <article>
        <h2>What GitHub and Google share</h2>
        <p>
          GitHub shares your public profile, and Google shares your basic profile (name and picture). The site reads two
          things from them: your account ID and a name to build your first username from. That is your GitHub username,
          or your first name on Google. The rest is not stored, and neither is the access token.
        </p>
      </article>
      <article>
        <h2>What other people can see</h2>
        <p>
          When you finish a ranked puzzle, the <Link to="/leaderboard">leaderboard</Link> for that day shows your
          username, time and rank to anyone, signed in or not. It stays there on past days too. If you signed up with
          Google, your username may start out as your first name. You can change it on your{' '}
          <Link to="/account">Account</Link> page, and past leaderboards then show the new one. Your streak, stats and
          letters are visible only to you.
        </p>
      </article>
      <article>
        <h2>Cookies and browser storage</h2>
        <p>There are no ads, trackers or third-party cookies.</p>
        <table className="storage-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">What it is for</th>
              <th scope="col">How long it lasts</th>
            </tr>
          </thead>
          <tbody>
            {BROWSER_STORAGE.map((item) => (
              <tr key={item.name}>
                <th scope="row">
                  <code>{item.name}</code> <span className="hint">{item.kind}</span>
                </th>
                <td>{item.purpose}</td>
                <td>{item.lasts}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </article>
      <article>
        <h2>Page counts</h2>
        <p>
          Vercel Web Analytics counts page views without cookies. It gets the page address without anything after a{' '}
          <code>?</code>, the site you came from, and your country, browser and device type. I use it to see which pages
          are used. Nothing is counted if your browser sends Global Privacy Control or Do Not Track.
        </p>
      </article>
      <article>
        <h2>Who else handles the data</h2>
        <ul>
          <li>Vercel hosts the site and its server, and counts the page views</li>
          <li>MongoDB Atlas hosts the database</li>
          <li>GitHub or Google handles sign-in, if you use it</li>
        </ul>
        <p>Their servers may be outside the Philippines. I don&apos;t sell your data or share it with anyone else.</p>
      </article>
      <article>
        <h2>How long it is kept</h2>
        <ul>
          <li>Your account and solves: until you delete them</li>
          <li>Sessions: until you log out, or as long as the cookie above lasts</li>
          <li>Request and failed login counts: about 15 minutes</li>
        </ul>
      </article>
      <article>
        <h2>Your rights</h2>
        <p>
          Under the Philippine Data Privacy Act you can ask what I hold about you, get a copy of it, have it corrected
          or deleted, and object to how it is used. If you think I handled your data badly, you can also complain to the{' '}
          <a href="https://privacy.gov.ph/">National Privacy Commission</a>.
        </p>
      </article>
      <article>
        <h2>Delete your account or data</h2>
        <p>
          Use Delete account at the bottom of your <Link to="/account">Account</Link> page. It removes your account,
          solves, leaderboard entries and sessions right away, and can&apos;t be undone. If you can&apos;t sign in,
          email <a href={`mailto:${EMAIL}`}>{EMAIL}</a> with your username and I&apos;ll check that the account is yours
          first.
        </p>
        <p>
          GitHub and Google keep their own record that you signed in here. You can remove Cryp-Cross in their settings.
        </p>
      </article>
      <article>
        <h2>Changes</h2>
        <p>If something important on this page is going to change, I&apos;ll say so on the site before it does.</p>
      </article>
    </SectionWrapper>
  );
}
