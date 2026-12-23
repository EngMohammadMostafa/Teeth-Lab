import { Compass } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { HOME, useAuth, type Role } from '@/auth/AuthContext';
import { GuestOnly, RequireRole } from '@/auth/guards';
import { InvoiceList, InvoicePage } from '@/components/domain/invoice';
import { AppShell } from '@/components/layout/AppShell';
import { ButtonLink } from '@/components/ui/Button';
import { Empty, Loading } from '@/components/ui/Display';
import DentistArchive from '@/pages/dentist/Archive';
import DentistDashboard from '@/pages/dentist/Dashboard';
import Laboratories, { LaboratoryDetail } from '@/pages/dentist/Laboratories';
import DentistMarketplace, { DentistPostDetail } from '@/pages/dentist/Marketplace';
import DentistOrderDetail from '@/pages/dentist/OrderDetail';
import OrderForm from '@/pages/dentist/OrderForm';
import DentistOrders from '@/pages/dentist/Orders';
import DentistSettings from '@/pages/dentist/Settings';
import LabMarketplace, { LabPostDetail } from '@/pages/lab/Marketplace';
import LabOrderDetail from '@/pages/lab/OrderDetail';
import LabOrders from '@/pages/lab/Orders';
import LabSettings from '@/pages/lab/Settings';
import Technicians, { TechnicianDetail } from '@/pages/lab/Technicians';
import Login from '@/pages/public/Login';
import Register from '@/pages/public/Register';
import RegisterDentist from '@/pages/public/RegisterDentist';
import RegisterLab from '@/pages/public/RegisterLab';
import VerificationPending from '@/pages/public/VerificationPending';
import VerificationResubmit from '@/pages/public/VerificationResubmit';
import Notifications from '@/pages/shared/Notifications';
import TechnicianArchive, { ArchiveDetail } from '@/pages/technician/Archive';
import TechnicianProfile from '@/pages/technician/Profile';
import TaskWorkspace from '@/pages/technician/TaskWorkspace';
import TechnicianTasks from '@/pages/technician/Tasks';

// Chart-heavy screens are loaded on demand.
const AdminDashboard = lazy(() => import('@/pages/admin/Dashboard'));
const LabDashboard = lazy(() => import('@/pages/lab/Dashboard'));
const Verifications = lazy(() => import('@/pages/admin/Verifications'));
const VerificationDetail = lazy(() => import('@/pages/admin/VerificationDetail'));
const Users = lazy(() => import('@/pages/admin/Users'));
const UserDetail = lazy(() => import('@/pages/admin/UserDetail'));
const ProsthesisTypes = lazy(() => import('@/pages/admin/ProsthesisTypes'));
const ActivityLogs = lazy(() => import('@/pages/admin/ActivityLogs'));

function Home() {
  const { me, restricted } = useAuth();
  if (restricted) return <Navigate to="/verification-resubmit" replace />;
  return <Navigate to={me ? HOME[me.user.role as Role] : '/login'} replace />;
}

const NotFound = () => (
  <div className="p-10">
    <Empty icon={Compass} title="الصفحة غير موجودة" action={<ButtonLink to="/">العودة للرئيسية</ButtonLink>} />
  </div>
);

export default function App() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route index element={<Home />} />
        <Route element={<GuestOnly />}>
          <Route path="login" element={<Login />} />
          <Route path="register" element={<Register />} />
          <Route path="register/dentist" element={<RegisterDentist />} />
          <Route path="register/lab-manager" element={<RegisterLab />} />
        </Route>
        <Route path="verification-pending" element={<VerificationPending />} />
        <Route path="verification-resubmit" element={<VerificationResubmit />} />

        <Route path="admin" element={<RequireRole role="ADMIN" />}>
          <Route element={<AppShell />}>
            <Route index element={<AdminDashboard />} />
            <Route path="verifications" element={<Verifications />} />
            <Route path="verifications/:id" element={<VerificationDetail />} />
            <Route path="users" element={<Users />} />
            <Route path="users/:id" element={<UserDetail />} />
            <Route path="prosthesis-types" element={<ProsthesisTypes />} />
            <Route path="activity-logs" element={<ActivityLogs />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>

        <Route path="dentist" element={<RequireRole role="DENTIST" />}>
          <Route element={<AppShell />}>
            <Route index element={<DentistDashboard />} />
            <Route path="orders" element={<DentistOrders />} />
            <Route path="orders/new" element={<OrderForm />} />
            <Route path="orders/:id" element={<DentistOrderDetail />} />
            <Route path="orders/:id/edit" element={<OrderForm />} />
            <Route path="laboratories" element={<Laboratories />} />
            <Route path="laboratories/:id" element={<LaboratoryDetail />} />
            <Route path="marketplace" element={<DentistMarketplace />} />
            <Route path="marketplace/:id" element={<DentistPostDetail />} />
            <Route path="invoices" element={<InvoiceList base="/dentist/invoices" role="dentist" />} />
            <Route path="invoices/:id" element={<InvoicePage base="/dentist/invoices" orderBase="/dentist/orders" />} />
            <Route path="archive" element={<DentistArchive />} />
            <Route path="settings" element={<DentistSettings />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>

        <Route path="lab" element={<RequireRole role="LAB_MANAGER" />}>
          <Route element={<AppShell />}>
            <Route index element={<LabDashboard />} />
            <Route path="orders" element={<LabOrders />} />
            <Route path="orders/:id" element={<LabOrderDetail />} />
            <Route path="marketplace" element={<LabMarketplace />} />
            <Route path="marketplace/:id" element={<LabPostDetail />} />
            <Route path="technicians" element={<Technicians />} />
            <Route path="technicians/:id" element={<TechnicianDetail />} />
            <Route path="invoices" element={<InvoiceList base="/lab/invoices" role="lab" />} />
            <Route path="invoices/:id" element={<InvoicePage base="/lab/invoices" orderBase="/lab/orders" />} />
            <Route path="settings" element={<LabSettings />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>

        <Route path="technician" element={<RequireRole role="TECHNICIAN" />}>
          <Route element={<AppShell />}>
            <Route index element={<TechnicianTasks />} />
            <Route path="tasks/:id" element={<TaskWorkspace />} />
            <Route path="archive" element={<TechnicianArchive />} />
            <Route path="archive/:id" element={<ArchiveDetail />} />
            <Route path="profile" element={<TechnicianProfile />} />
            <Route path="notifications" element={<Notifications />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
