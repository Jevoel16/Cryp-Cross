import { Link } from 'react-router-dom';

// How it works lives in the header nav; the footer carries the credit line and the Accessibility statement.
export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <p className="footer-credit">
          Built by <a href="https://github.com/Jevoel16">Sprucetrap</a>.{' '}
          <a href="https://github.com/Jevoel16/Cryp-Cross/blob/main/LICENSE">License</a> ·{' '}
          <Link to="/accessibility">Accessibility</Link>
        </p>
      </div>
    </footer>
  );
}
