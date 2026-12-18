export class LoginTracker implements DurableObject {
  private state: DurableObjectState;

  constructor(state: DurableObjectState, env: any) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const action = url.searchParams.get('action') || 'get';
    const key = url.searchParams.get('key') || 'default';

    if (action === 'record-failure') {
      const current = (await this.state.storage.get<number>('failures:' + key)) || 0;
      const next = current + 1;
      await this.state.storage.put('failures:' + key, next);
      await this.state.storage.setAlarm(Date.now() + 24 * 60 * 60 * 1000);
      return Response.json({ failures: next });
    }

    if (action === 'clear') {
      await this.state.storage.delete('failures:' + key);
      return Response.json({ failures: 0 });
    }

    const failures = (await this.state.storage.get<number>('failures:' + key)) || 0;
    return Response.json({ failures });
  }

  async alarm(): Promise<void> {
    const all = await this.state.storage.list();
    const keysToDelete: string[] = [];
    for (const [k] of all) {
      if (k.startsWith('failures:')) keysToDelete.push(k);
    }
    if (keysToDelete.length > 0) {
      await this.state.storage.delete(keysToDelete);
    }
  }
}