/** Full business cycle through the real HTTP API, checking every response against the contract. */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closeDb, runMigrations } from '../src/db/client.js';
import { crownStl, pdfBuffer } from '../src/db/samples.js';
import { DEMO_ACCOUNTS, seedBaseData } from '../src/db/seedData.js';
import { stripe, webhookSecret } from '../src/lib/stripe.js';
import { operations, record, seen, violations } from './contract.js';

const app = createApp();
const agent = request(app);
const PASSWORD = 'Passw0rd!test';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const hours = JSON.stringify([{ dayOfWeek: 'SUNDAY', startTime: '09:00', endTime: '17:00' }]);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

function call(method: Method, url: string, token?: string) {
  const test = agent[method](`/api/v1${url}`);
  if (token) test.set('Authorization', `Bearer ${token}`);
  return test;
}

/** Sends a request, records it against the contract and asserts the status. */
async function hit(method: Method, url: string, status: number, test: request.Test) {
  const res = await test;
  record(method, url, res.status, res.body);
  expect(res.status, `${method.toUpperCase()} ${url} → ${JSON.stringify(res.body)}`).toBe(status);
  return res.body;
}
const api = (method: Method, url: string, token: string | undefined, status: number, body?: object) => {
  const test = call(method, url, token);
  return hit(method, url, status, body ? test.send(body) : test);
};
const login = async (identifier: string, password = PASSWORD) =>
  (await api('post', '/auth/login', undefined, 200, { identifier, password })).data;

const state: Record<string, any> = {};

beforeAll(async () => {
  await runMigrations();
  await seedBaseData({ demoAccounts: false });
});
afterAll(closeDb);

function registerDentist(email: string, phone: string) {
  const test = call('post', '/auth/register/dentist')
    .field('fullName', 'د. اختبار الدورة')
    .field('email', email)
    .field('phone', phone)
    .field('password', PASSWORD)
    .field('specialization', 'Prosthodontics')
    .field('clinicName', 'عيادة الاختبار')
    .field('clinicLocation', 'دمشق')
    .field('workingHours', hours);
  for (const type of ['UNIVERSITY_DEGREE', 'CLINIC_LICENSE', 'CLINIC_CARD']) {
    test.field('documentTypes', type).attach('documents', pdfBuffer(type), `${type}.pdf`);
  }
  return test;
}

function registerLab(email: string, phone: string, typeIds: number[]) {
  const test = call('post', '/auth/register/lab-manager')
    .field('fullName', 'مدير مخبر الاختبار')
    .field('email', email)
    .field('phone', phone)
    .field('password', PASSWORD)
    .field('laboratoryName', `مخبر ${phone.slice(-3)}`)
    .field('address', 'دمشق - المزة')
    .field('contactInfo', phone)
    .field('workingHours', hours)
    .field('prosthesisTypeIds', JSON.stringify(typeIds));
  for (const type of ['LAB_LICENSE', 'COMMERCIAL_REGISTRY']) {
    test.field('documentTypes', type).attach('documents', pdfBuffer(type), `${type}.pdf`);
  }
  return test;
}

describe('accounts and verification', () => {
  it('logs the seeded admin in and lists the catalog', async () => {
    const env = await import('../src/config/env.js');
    state.admin = (await login(DEMO_ACCOUNTS.admin, env.env.SEED_PASSWORD)).accessToken;
    state.types = (await api('get', '/prosthesis-types', undefined, 200)).data.map((t: any) => t.prosthesisTypeId);
    expect(state.types.length).toBeGreaterThan(3);
  });

  it('registers applicants as pending and blocks their login', async () => {
    await hit('post', '/auth/register/dentist', 201, registerDentist('dr@test.local', '+963900000001'));
    await hit('post', '/auth/register/lab-manager', 201, registerLab('lab-a@test.local', '+963900000002', state.types.slice(0, 3)));
    await hit('post', '/auth/register/lab-manager', 201, registerLab('lab-b@test.local', '+963900000003', state.types.slice(0, 2)));
    await hit('post', '/auth/register/dentist', 409, registerDentist('dr@test.local', '+963900000009'));
    const res = await api('post', '/auth/login', undefined, 403, { identifier: 'dr@test.local', password: PASSWORD });
    expect(res.error.code).toBe('ACCOUNT_PENDING_VERIFICATION');
    await api('post', '/auth/login', undefined, 401, { identifier: 'dr@test.local', password: 'wrong-password' });
  });

  it('refuses executables disguised as documents', async () => {
    const test = call('post', '/auth/register/dentist')
      .field('fullName', 'ملف مزيف')
      .attach('documents', Buffer.from('MZ not a pdf'), 'degree.pdf');
    await hit('post', '/auth/register/dentist', 400, test);
  });

  it('rejects, takes a resubmission, then approves', async () => {
    const pending = (await api('get', '/admin/verifications?status=PENDING', state.admin, 200)).data;
    expect(pending).toHaveLength(3);
    const dentist = pending.find((v: any) => v.applicantEmail === 'dr@test.local');
    const detail = (await api('get', `/admin/verifications/${dentist.verificationRequestId}`, state.admin, 200)).data;
    const file = await agent.get(detail.documents[0].fileUrl);
    expect(file.status).toBe(200);
    expect((await agent.get(detail.documents[0].fileUrl.replace(/signature=.{4}/, 'signature=0000'))).status).toBe(403);

    await api('post', `/admin/verifications/${dentist.verificationRequestId}/reject`, state.admin, 400, {});
    await api('post', `/admin/verifications/${dentist.verificationRequestId}/reject`, state.admin, 200, {
      rejectionReason: 'صورة رخصة العيادة غير واضحة',
    });
    const limited = await login('dr@test.local');
    expect(limited.requiresVerificationResubmission).toBe(true);
    await api('get', '/orders', limited.accessToken, 403);
    const mine = (await api('get', '/auth/verification/me', limited.accessToken, 200)).data;
    const old = mine.documents.find((d: any) => d.documentType === 'CLINIC_LICENSE');
    const resubmit = call('post', '/auth/verification/resubmit', limited.accessToken)
      .field('updatedProfileData', JSON.stringify({ clinicName: 'عيادة الاختبار المحدثة' }))
      .field('replaceDocumentIds', JSON.stringify([old.documentId]))
      .field('documentTypes', 'CLINIC_LICENSE')
      .attach('documents', PNG, 'license.png');
    const next = (await hit('post', '/auth/verification/resubmit', 200, resubmit)).data;
    expect(next.documents).toHaveLength(3);
    expect(next.verificationStatus).toBe('PENDING');

    const again = (await api('get', '/admin/verifications?status=PENDING', state.admin, 200)).data;
    for (const v of again) await api('post', `/admin/verifications/${v.verificationRequestId}/approve`, state.admin, 200);
    await api('post', `/admin/verifications/${next.verificationRequestId}/approve`, state.admin, 409);
  });

  it('routes each role after approval and rotates refresh tokens', async () => {
    const dentist = await login('dr@test.local');
    state.dentist = dentist.accessToken;
    const lab = await login('+963900000002');
    expect(lab.user.role).toBe('LAB_MANAGER');
    state.lab = lab.accessToken;
    state.labId = lab.laboratory.laboratoryId;
    const labB = await login('lab-b@test.local');
    state.labB = labB.accessToken;
    state.labBId = labB.laboratory.laboratoryId;

    const rotated = (await api('post', '/auth/refresh', undefined, 200, { refreshToken: dentist.refreshToken })).data;
    await api('post', '/auth/refresh', undefined, 401, { refreshToken: dentist.refreshToken });
    await api('post', '/auth/logout', rotated.accessToken, 200, { refreshToken: rotated.refreshToken });
    await api('post', '/auth/refresh', undefined, 401, { refreshToken: rotated.refreshToken });
    await api('get', '/auth/me', state.dentist, 200);
    await api('get', '/dentist/dashboard', state.lab, 403);
    await api('get', '/dentist/dashboard', undefined, 401);
  });

  it('serves and updates settings and profiles', async () => {
    await api('get', '/dentist/profile', state.dentist, 200);
    await api('patch', '/dentist/profile', state.dentist, 200, { clinicLocation: 'دمشق - أبو رمانة' });
    await api('patch', '/dentist/profile', state.dentist, 400, { specialization: 'تغيير غير مسموح' });
    await api('get', '/lab/settings', state.lab, 200);
    await api('patch', '/lab/settings', state.lab, 200, { address: 'دمشق - الشعلان' });
    await hit('post', '/auth/register/lab-manager', 201, registerLab('lab-c@test.local', '+963900000004', state.types.slice(0, 1)));
    // A laboratory still under review never appears in the directory.
    expect((await api('get', '/laboratories', state.dentist, 200)).data).toHaveLength(2);
    await api('get', '/laboratories?location=دمشق', state.dentist, 200);
    await api('get', '/laboratories', state.admin, 403);
    await api('get', `/laboratories/${state.labId}`, state.dentist, 200);
  });
});

const item = (typeId: number) => ({
  prosthesisTypeId: typeId,
  fdiToothNumbers: [11, 21],
  material: 'Zirconia',
  color: 'A2',
  measurements: 'سماكة 0.8 مم',
  technicalSpecifications: 'حواف chamfer',
});
const newOrder = async (patientCode: string, extra: object = {}) =>
  (await api('post', '/orders', state.dentist, 201, {
    patientCode,
    requestedDeliveryDate: inDays(10),
    generalInstructions: 'تعليمات عامة',
    items: [item(state.types[0]), item(state.types[1])],
    ...extra,
  })).data;
const offer = { proposedPrice: 350, currency: 'USD', estimatedDeliveryDate: inDays(7), notes: 'يشمل التعديلات' };

describe('orders, offers and marketplace', () => {
  it('saves a draft with a 3D scan and serves it only to allowed users', async () => {
    await api('post', '/orders', state.dentist, 400, {
      patientCode: 'اسم المريض', requestedDeliveryDate: inDays(5), items: [item(state.types[0])],
    });
    const draft = await newOrder('PT-001');
    expect(draft.orderStatus).toBe('DRAFT');
    state.orderId = draft.orderId;
    const upload = call('post', `/orders/${draft.orderId}/attachments`, state.dentist)
      .field('purpose', 'INITIAL_SPEC')
      .field('itemId', String(draft.items[0].itemId))
      .attach('files', crownStl(), 'scan.stl')
      .attach('files', PNG, 'photo.png');
    const files = (await hit('post', `/orders/${draft.orderId}/attachments`, 201, upload)).data;
    state.attachmentId = files[0].attachmentId;
    await api('delete', `/orders/${draft.orderId}/attachments/${files[1].attachmentId}`, state.dentist, 200);
    await hit('get', `/attachments/${state.attachmentId}/preview`, 200, call('get', `/attachments/${state.attachmentId}/preview`, state.dentist));
    await api('get', `/attachments/${state.attachmentId}/download`, state.lab, 403);
    await api('put', `/orders/${draft.orderId}`, state.dentist, 200, { generalInstructions: 'تعليمات محدثة' });
    await api('get', `/orders/${draft.orderId}`, state.lab, 403);
  });

  it('runs a direct order: send, offer, accept', async () => {
    const id = state.orderId;
    await api('post', `/orders/${id}/send-direct`, state.dentist, 200, { laboratoryId: state.labId });
    await api('put', `/orders/${id}`, state.dentist, 409, { generalInstructions: 'x' });
    await api('get', `/orders/${id}`, state.lab, 200);
    await hit('get', `/attachments/${state.attachmentId}/download`, 200, call('get', `/attachments/${state.attachmentId}/download`, state.lab));
    await api('get', `/orders/${id}`, state.labB, 403);
    await api('post', `/orders/${id}/notes`, state.lab, 201, { content: 'هل اللون مؤكد؟' });
    await api('post', `/orders/${id}/notes`, state.dentist, 201, { content: 'نعم A2' });
    await api('get', `/orders/${id}/notes`, state.dentist, 200);
    await api('post', `/orders/${id}/tasks`, state.lab, 409, {
      title: 'قبل الاتفاق', technicianId: 1, dueDate: inDays(2),
    });
    const sent = (await api('post', `/orders/${id}/offers`, state.lab, 201, offer)).data;
    await api('post', `/orders/${id}/offers`, state.lab, 409, offer);
    const agreed = (await api('post', `/offers/${sent.offerId}/accept`, state.dentist, 200)).data;
    expect(agreed.orderStatus).toBe('AGREED');
    expect(agreed.agreedPrice).toBe(350);
    await api('post', `/offers/${sent.offerId}/accept`, state.dentist, 409);
    await api('post', `/orders/${id}/cancel`, state.dentist, 409, {});
  });

  it('handles lab rejection, resend, offer rejection and cancellation', async () => {
    const first = await newOrder('PT-002', { laboratoryId: state.labId });
    expect(first.orderStatus).toBe('PENDING_LAB_OFFER');
    await api('post', `/orders/${first.orderId}/lab-reject`, state.lab, 400, {});
    await api('post', `/orders/${first.orderId}/lab-reject`, state.lab, 200, { rejectionReason: 'ضغط عمل حالياً' });
    await api('post', `/orders/${first.orderId}/send-direct`, state.dentist, 200, { laboratoryId: state.labBId });
    const quoted = (await api('post', `/orders/${first.orderId}/offers`, state.labB, 201, offer)).data;
    await api('post', `/offers/${quoted.offerId}/reject`, state.dentist, 200, { reason: 'السعر مرتفع' });
    expect((await api('get', `/orders/${first.orderId}`, state.dentist, 200)).data.orderStatus).toBe('OFFER_REJECTED_CLOSED');
    const second = await newOrder('PT-003');
    await api('post', `/orders/${second.orderId}/cancel`, state.dentist, 200, { reason: 'أُلغي الموعد' });
  });

  it('publishes to the marketplace, compares offers and awards one', async () => {
    const order = await newOrder('PT-004');
    const post = (await api('post', '/marketplace/posts', state.dentist, 201, { orderId: order.orderId })).data;
    const listed = (await api('get', '/marketplace/posts', state.lab, 200)).data;
    expect(listed.map((p: any) => p.postId)).toContain(post.postId);
    expect(JSON.stringify(listed)).not.toContain('PT-004');
    await api('get', `/marketplace/posts/${post.postId}`, state.labB, 200);
    const a = (await api('post', `/marketplace/posts/${post.postId}/offers`, state.lab, 201, offer)).data;
    await api('post', `/marketplace/posts/${post.postId}/offers`, state.lab, 409, offer);
    const b = (await api('post', `/marketplace/posts/${post.postId}/offers`, state.labB, 201, { ...offer, proposedPrice: 300 })).data;
    expect((await api('get', `/marketplace/posts/${post.postId}`, state.labB, 200)).data.offers).toHaveLength(1);
    expect((await api('get', `/marketplace/posts/${post.postId}`, state.dentist, 200)).data.offers).toHaveLength(2);
    await api('post', `/offers/${a.offerId}/accept`, state.dentist, 200);
    await api('post', `/offers/${b.offerId}/accept`, state.dentist, 409);
    const lost = (await api('get', `/marketplace/posts/${post.postId}`, state.labB, 200)).data;
    expect(lost.offers[0].offerStatus).toBe('NOT_SELECTED');

    const other = await newOrder('PT-005');
    const open = (await api('post', '/marketplace/posts', state.dentist, 201, { orderId: other.orderId })).data;
    await api('patch', `/marketplace/posts/${open.postId}/close`, state.dentist, 200);
    expect((await api('get', `/orders/${other.orderId}`, state.dentist, 200)).data.orderStatus).toBe('DRAFT');
  });
});

describe('production, delivery, rework and payment', () => {
  it('creates technicians and tasks with reassignment', async () => {
    const make = async (n: number) =>
      (await api('post', '/lab/technicians', state.lab, 201, {
        fullName: `فني رقم ${n}`, email: `tech${n}@test.local`, phone: `+96390000010${n}`,
        password: PASSWORD, specialization: 'CAD/CAM',
      })).data;
    state.tech1 = await make(1);
    state.tech2 = await make(2);
    state.t1 = (await login('tech1@test.local')).accessToken;
    state.t2 = (await login('tech2@test.local')).accessToken;
    await api('get', '/lab/technicians', state.lab, 200);
    await api('patch', `/lab/technicians/${state.tech1.technicianId}`, state.lab, 200, { specialization: 'زيركون' });
    await api('get', `/lab/technicians/${state.tech1.technicianId}`, state.labB, 404);

    const task = (await api('post', `/orders/${state.orderId}/tasks`, state.lab, 201, {
      title: 'تصميم التاج', description: 'تصميم رقمي', technicianId: state.tech2.technicianId,
      dueDate: inDays(3), priority: 'HIGH',
    })).data;
    state.taskId = task.taskId;
    await api('patch', `/tasks/${state.taskId}/reassign`, state.lab, 200, { technicianId: state.tech1.technicianId });
    await api('get', `/technician/tasks/${state.taskId}`, state.t2, 403);
    await api('get', `/orders/${state.orderId}/tasks`, state.lab, 200);
    await api('get', `/lab/technicians/${state.tech1.technicianId}`, state.lab, 200);
    await api('get', '/lab/dashboard/productivity', state.lab, 200);
  });

  const work = async (taskId: number, token: string) => {
    await api('post', `/technician/tasks/${taskId}/start`, token, 200);
    for (const newStage of ['DIGITAL_DESIGN', 'MANUFACTURING', 'FINISHING', 'INTERNAL_QC_READY']) {
      await api('post', `/technician/tasks/${taskId}/progress`, token, 200, { newStage, notes: newStage });
    }
  };

  it('lets the technician execute and upload design files', async () => {
    await api('get', '/technician/tasks', state.t1, 200);
    await api('get', `/technician/tasks/${state.taskId}`, state.t1, 200);
    await api('patch', `/orders/${state.orderId}/stage`, state.lab, 409, { status: 'QUALITY_CHECK' });
    await work(state.taskId, state.t1);
    const upload = call('post', `/tasks/${state.taskId}/files`, state.t1).attach('files', crownStl(), 'design.stl');
    const files = (await hit('post', `/tasks/${state.taskId}/files`, 201, upload)).data;
    await api('get', `/tasks/${state.taskId}/files`, state.lab, 200);
    await hit('get', `/task-files/${files[0].taskFileId}/download`, 200, call('get', `/task-files/${files[0].taskFileId}/download`, state.lab));
    await api('get', `/task-files/${files[0].taskFileId}/download`, state.labB, 403);
    await api('post', `/technician/tasks/${state.taskId}/complete`, state.t1, 200, { notes: 'انتهيت' });
    // Completing a task never completes the order.
    expect((await api('get', `/orders/${state.orderId}`, state.dentist, 200)).data.orderStatus).toBe('IN_PROGRESS');
  });

  it('issues an invoice that cannot be paid before acceptance', async () => {
    const id = state.orderId;
    await api('patch', `/orders/${id}/stage`, state.lab, 200, { status: 'QUALITY_CHECK' });
    await api('patch', `/orders/${id}/stage`, state.lab, 200, { status: 'READY_FOR_DELIVERY' });
    const invoice = (await api('post', `/orders/${id}/invoice`, state.lab, 201)).data;
    state.invoiceId = invoice.invoiceId;
    expect(invoice.isPayable).toBe(false);
    await api('post', `/orders/${id}/invoice`, state.lab, 409);
    const refused = await api('post', `/invoices/${invoice.invoiceId}/pay`, state.dentist, 409, {});
    expect(refused.error.code).toBe('PRODUCT_NOT_ACCEPTED');
  });

  it('keeps payment locked through rework, then accepts', async () => {
    const id = state.orderId;
    const first = (await api('post', `/orders/${id}/deliveries`, state.lab, 201, { deliveryNotes: 'التسليم الأول' })).data;
    const reject = call('post', `/orders/${id}/inspections/reject-rework`, state.dentist)
      .field('deliveryId', String(first.deliveryId))
      .field('inspectionNotes', 'الحواف غير منطبقة')
      .attach('evidenceFiles', PNG, 'margin.png');
    await hit('post', `/orders/${id}/inspections/reject-rework`, 201, reject);
    expect((await api('get', `/orders/${id}`, state.dentist, 200)).data.orderStatus).toBe('REWORK_REQUIRED');
    await api('post', `/invoices/${state.invoiceId}/pay`, state.dentist, 409, {});

    const redo = (await api('post', `/orders/${id}/tasks`, state.lab, 201, {
      title: 'تعديل الحواف', technicianId: state.tech2.technicianId, dueDate: inDays(2), priority: 'URGENT',
    })).data;
    await work(redo.taskId, state.t2);
    await api('post', `/technician/tasks/${redo.taskId}/complete`, state.t2, 200, {});
    await api('patch', `/orders/${id}/stage`, state.lab, 200, { status: 'QUALITY_CHECK' });
    await api('patch', `/orders/${id}/stage`, state.lab, 200, { status: 'READY_FOR_DELIVERY' });
    const second = (await api('post', `/orders/${id}/deliveries`, state.lab, 201, {})).data;
    expect(second.cycleNumber).toBe(2);
    await api('post', `/orders/${id}/inspections/accept`, state.dentist, 201, { deliveryId: second.deliveryId });
    expect((await api('get', `/orders/${id}/deliveries`, state.dentist, 200)).data).toHaveLength(2);
    expect((await api('get', `/orders/${id}/inspections`, state.lab, 200)).data).toHaveLength(2);
  });

  const webhook = (payload: string, signature: string) =>
    agent.post('/api/v1/payments/stripe/webhook').set('Content-Type', 'application/json').set('Stripe-Signature', signature).send(payload);

  it('completes the order only through a signed Stripe webhook', async () => {
    const invoice = (await api('get', `/invoices/${state.invoiceId}`, state.dentist, 200)).data;
    expect(invoice.isPayable).toBe(true);
    await api('post', `/invoices/${state.invoiceId}/pay`, state.dentist, 400, { successUrl: 'https://evil.example/ok' });
    const session = (await api('post', `/invoices/${state.invoiceId}/pay`, state.dentist, 200, {})).data;
    const payload = JSON.stringify({
      id: 'evt_test_1', object: 'event', type: 'checkout.session.completed',
      data: { object: { id: session.stripeSessionId, object: 'checkout.session', payment_status: 'paid', amount_total: 35000 } },
    });
    await hit('post', '/payments/stripe/webhook', 400, webhook(payload, 't=1,v1=bad'));
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: webhookSecret });
    await hit('post', '/payments/stripe/webhook', 200, webhook(payload, signature));
    await hit('post', '/payments/stripe/webhook', 200, webhook(payload, signature));
    const paid = (await api('get', `/invoices/${state.invoiceId}`, state.dentist, 200)).data;
    expect(paid.invoiceStatus).toBe('PAID');
    expect(paid.payments.filter((p: any) => p.paymentStatus === 'SUCCEEDED')).toHaveLength(1);
    const order = (await api('get', `/orders/${state.orderId}`, state.dentist, 200)).data;
    expect(order.orderStatus).toBe('COMPLETED');
    await api('post', `/invoices/${state.invoiceId}/pay`, state.dentist, 409, {});
    await api('get', '/invoices', state.lab, 200);
  });

  it('records a rating, archives and notifications', async () => {
    const rating = { qualityRating: 5, deliveryRating: 4, communicationRating: 5, comment: 'عمل ممتاز' };
    await api('post', `/orders/${state.orderId}/rating`, state.dentist, 201, rating);
    await api('post', `/orders/${state.orderId}/rating`, state.dentist, 409, rating);
    expect((await api('get', `/laboratories/${state.labId}`, state.dentist, 200)).data.reviews).toHaveLength(1);
    expect((await api('get', '/dentist/archive?patientCode=PT-001', state.dentist, 200)).data).toHaveLength(1);
    expect((await api('get', '/technician/archive', state.t1, 200)).data).toHaveLength(1);
    await api('get', `/technician/archive/${state.taskId}`, state.t1, 200);
    await api('get', '/orders?search=PT-00&overdueOnly=false', state.dentist, 200);
    await api('get', '/dentist/dashboard', state.dentist, 200);
    const list = await api('get', '/notifications', state.dentist, 200);
    expect(list.unreadCount).toBeGreaterThan(0);
    await api('patch', `/notifications/${list.data[0].notificationId}/read`, state.dentist, 200);
    await api('patch', `/notifications/${list.data[0].notificationId}/read`, state.lab, 404);
    await api('patch', '/notifications/read-all', state.dentist, 200);
  });
});

describe('accounts administration', () => {
  it('manages technicians, users and the catalog', async () => {
    await api('get', '/technician/profile', state.t1, 200);
    await api('patch', '/technician/profile', state.t1, 200, { fullName: 'فني محدث' });
    await api('patch', '/technician/profile', state.t1, 400, { specialization: 'ممنوع' });
    const id = state.tech1.technicianId;
    await api('patch', `/lab/technicians/${id}/deactivate`, state.lab, 200, {
      reason: 'إجازة طويلة', reassignActiveTasksToTechnicianId: state.tech2.technicianId,
    });
    await api('get', '/technician/tasks', state.t1, 403);
    await api('patch', `/lab/technicians/${id}/reactivate`, state.lab, 200);

    await api('get', '/admin/dashboard/stats', state.admin, 200);
    await api('get', '/admin/dashboard/stats?period=MONTH', state.admin, 200);
    const users = (await api('get', '/admin/users?role=DENTIST', state.admin, 200)).data;
    const userId = users[0].userId;
    await api('get', `/admin/users/${userId}`, state.admin, 200);
    await api('patch', `/admin/users/${userId}/deactivate`, state.admin, 200, { reason: 'مراجعة' });
    await api('get', '/orders', state.dentist, 403);
    await api('patch', `/admin/users/${userId}/activate`, state.admin, 200);
    await api('patch', `/admin/users/${userId}/deactivate`, state.admin, 200, { reason: 'مراجعة ثانية' });
    await api('patch', `/admin/users/${userId}/reactivate`, state.admin, 200);
    await api('patch', `/admin/users/${userId}/activate`, state.admin, 409);

    const type = (await api('post', '/admin/prosthesis-types', state.admin, 201, { name: 'Night Guard', description: 'واقي ليلي' })).data;
    await api('post', '/admin/prosthesis-types', state.admin, 409, { name: 'night  guard', description: 'مكرر' });
    await api('put', `/admin/prosthesis-types/${type.prosthesisTypeId}`, state.admin, 200, { name: 'Night Guard Pro', description: 'واقي ليلي' });
    await api('patch', `/admin/prosthesis-types/${type.prosthesisTypeId}/deactivate`, state.admin, 200);
    await api('patch', `/admin/prosthesis-types/${type.prosthesisTypeId}/activate`, state.admin, 200);
    await api('get', '/prosthesis-types?includeInactive=true', state.admin, 200);
    await api('get', '/admin/activity-logs', state.admin, 200);
    await api('patch', '/auth/change-password', state.lab, 200, { currentPassword: PASSWORD, newPassword: `${PASSWORD}2` });
  });
});

describe('contract', () => {
  it('routes every operation in the Swagger file', async () => {
    expect(operations).toHaveLength(91);
    const missing = [];
    for (const { method, path } of operations) {
      const res = await call(method as Method, path.replace(/\{[^}]+\}/g, '1'));
      if (res.body?.error?.message === 'المسار غير موجود') missing.push(`${method} ${path}`);
    }
    expect(missing).toEqual([]);
  });

  it('exercised every operation successfully', () => {
    const untested = operations.map((o) => `${o.method.toUpperCase()} ${o.path}`).filter((label) => !seen.has(label));
    expect(untested).toEqual([]);
  });

  it('matched the documented response schemas', () => {
    expect([...violations].sort()).toEqual([]);
  });
});
