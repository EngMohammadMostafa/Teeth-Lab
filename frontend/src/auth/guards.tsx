import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { HOME, useAuth, type Role } from './AuthContext';

export function RequireRole({ role }: { role: Role }) {
  const { me, restricted } = useAuth();
  const location = useLocation();
  if (restricted) return <Navigate to="/verification-resubmit" replace />;
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (me.user.role !== role) return <Navigate to={HOME[me.user.role as Role]} replace />;
  return <Outlet />;
}

export function GuestOnly() {
  const { me } = useAuth();
  return me ? <Navigate to={HOME[me.user.role as Role]} replace /> : <Outlet />;
}
