import { useState, type ReactNode } from 'react';
import { LogOut, Menu, X, type LucideIcon } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useTeacherFeedback } from './teacher/TeacherFeedbackContext';

export type RoleDashboardNavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
};

export function RoleDashboardShell({
  roleLabel, fullName, title, navigation, activeItem, onNavigate, onLogout, headerAction, children
}: {
  roleLabel: string;
  fullName: string;
  title: string;
  navigation: RoleDashboardNavItem[];
  activeItem: string;
  onNavigate: (id: string) => void;
  onLogout: () => void;
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { confirm } = useTeacherFeedback();
  const initials = fullName.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || roleLabel.slice(0, 1).toUpperCase();

  async function handleLogout() {
    const ok = await confirm({
      title: 'Do you want to sign out?',
      message: 'Make sure your latest changes are saved before leaving.',
      confirmLabel: 'Sign out',
      cancelLabel: 'Cancel',
      tone: 'danger'
    });
    if (ok) onLogout();
  }

  function select(id: string) {
    setMenuOpen(false);
    onNavigate(id);
  }

  return (
    <div className="tg-shell eg-role-shell">
      <aside className={menuOpen ? 'tg-sidebar open' : 'tg-sidebar'} aria-label={roleLabel + ' navigation'}>
        <div className="tg-brand-row">
          <BrandLogo size="sm" />
          <button type="button" className="tg-close-btn" onClick={() => setMenuOpen(false)} aria-label="Close navigation">
            <X size={20} />
          </button>
        </div>
        <nav className="tg-nav-scroll">
          <div className="tg-nav-group-label">WORKSPACE</div>
          {navigation.map(item => {
            const Icon = item.icon;
            const active = activeItem === item.id;
            return (
              <button key={item.id} type="button" className={active ? 'tg-nav-item active' : 'tg-nav-item'}
                aria-current={active ? 'page' : undefined} onClick={() => select(item.id)}>
                <Icon size={17} strokeWidth={1.9} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="tg-sidebar-footer">
          <div className="tg-avatar" aria-hidden="true">{initials}</div>
          <div className="tg-profile-meta">
            <strong>{fullName || roleLabel}</strong>
            <span>{roleLabel}</span>
          </div>
          <button type="button" className="tg-logout-btn" onClick={() => void handleLogout()} aria-label="Sign out" title="Sign out">
            <LogOut size={16} />
          </button>
        </div>
      </aside>
      {menuOpen && <button type="button" className="tg-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
      <div className="tg-main">
        <header className="tg-topbar">
          <div className="tg-topbar-left">
            <button type="button" className="tg-menu-btn" onClick={() => setMenuOpen(true)} aria-label="Open navigation">
              <Menu size={22} />
            </button>
            <h1 className="tg-topbar-title">{title}</h1>
          </div>
          <div className="tg-topbar-actions">{headerAction}</div>
        </header>
        <main className="tg-content">{children}</main>
      </div>
    </div>
  );
}
