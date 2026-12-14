import axios from 'axios';
import logger from '../utils/logger';

export interface CalendarEventData {
    id?: string;
    summary: string;
    description?: string;
    location?: string;
    startDate: Date;
    endDate: Date;
    attendees?: string[]; // Emails
}

export class GoogleCalendarService {
    /**
     * Create event
     */
    async createEvent(accessToken: string, event: CalendarEventData): Promise<string | null> {
        try {
            const response = await axios.post('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
                summary: event.summary,
                description: event.description,
                location: event.location,
                start: { dateTime: event.startDate.toISOString() },
                end: { dateTime: event.endDate.toISOString() },
                attendees: event.attendees?.map(email => ({ email }))
            }, {
                timeout: 15000, headers: { Authorization: `Bearer ${accessToken}` }
            });
            return (response.data as { id: string }).id;
        } catch (error: unknown) {
            const err = error as { response?: { data?: unknown }, message?: string };
            logger.error('Google Calendar Error: Failed to create event', { error: err.response?.data || err.message });
            return null;
        }
    }

    /**
     * Update event
     */
    async updateEvent(accessToken: string, eventId: string, event: CalendarEventData): Promise<boolean> {
        try {
            await axios.put(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`, {
                summary: event.summary,
                description: event.description,
                location: event.location,
                start: { dateTime: event.startDate.toISOString() },
                end: { dateTime: event.endDate.toISOString() },
                attendees: event.attendees?.map(email => ({ email }))
            }, {
                timeout: 15000, headers: { Authorization: `Bearer ${accessToken}` }
            });
            return true;
        } catch (error: unknown) {
            const err = error as { response?: { data?: unknown }, message?: string };
            logger.error('Google Calendar Error: Failed to update event', { error: err.response?.data || err.message });
            return false;
        }
    }

    /**
     * Delete event
     */
    async deleteEvent(accessToken: string, eventId: string): Promise<boolean> {
        try {
            await axios.delete(`https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(eventId)}`, {
                timeout: 15000, headers: { Authorization: `Bearer ${accessToken}` }
            });
            return true;
        } catch (error: unknown) {
            const err = error as { response?: { data?: unknown }, message?: string };
            logger.error('Google Calendar Error: Failed to delete event', { error: err.response?.data || err.message });
            return false;
        }
    }
}

export default new GoogleCalendarService();
