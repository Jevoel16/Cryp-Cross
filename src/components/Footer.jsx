// Info pages live in the header nav, so the footer only carries the credit line.
export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <p className="footer-credit">
          Built by <a href="https://github.com/Jevoel16">Sprucetrap</a>.{' '}
          <a href="https://github.com/Jevoel16/Cryp-Cross/blob/main/LICENSE">License</a>
        </p>
      </div>
    </footer>
  );
}
