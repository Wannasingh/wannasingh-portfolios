import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from "vitest";
import { sendEmail } from '@/lib/email';
import { toast } from 'sonner';

// Mock fetch
global.fetch = vi.fn();

describe('sendEmail utility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends email successfully and calls resetForm', async () => {
    (global.fetch as Mock).mockResolvedValue({
      ok: true,
      json: async () => ({ message: 'Success' })
    });

    const resetForm = vi.fn();
    const formData = {
      name: 'Test',
      email: 'test@test.com',
      message: 'Hello'
    };

    await expect(sendEmail(formData, resetForm)).resolves.toEqual('Message sent successfully!');
    
    // Fast-forward setTimeout
    vi.runAllTimers();

    
    expect(global.fetch).toHaveBeenCalledWith('/api/send-email', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify(formData)
    }));
    expect(toast.promise).toHaveBeenCalled();
    expect(resetForm).toHaveBeenCalled();
  });

  it('throws an error when fetch fails', async () => {
    (global.fetch as Mock).mockResolvedValue({
      ok: false
    });

    const resetForm = vi.fn();
    const formData = {
      name: 'Test',
      email: 'test@test.com',
      message: 'Hello'
    };

    await expect(sendEmail(formData, resetForm)).rejects.toThrow('Failed to send message');
    
    expect(resetForm).not.toHaveBeenCalled();
  });
});
