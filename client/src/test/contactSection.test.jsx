import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import CustomerContactSection from '../components/customer/CustomerContactSection.jsx';
import CustomerFooter from '../components/customer/CustomerFooter.jsx';

describe('Contact Us, Online Reservation & Luxury Footer sections', () => {
  const RESTAURANT = {
    restaurantName: 'Spice Courtyard',
    address: '42 Indiranagar 100 Feet Road, Bengaluru 560038',
    timings: 'Mon–Sun: 11:30 AM – 11:00 PM IST',
    contactPhone: '+91 80 4123 5678',
    contactEmail: 'hello@spicecourtyard.in',
    gstin: '29AABCS1429B1Z5',
    fssaiNumber: '11223344005566',
  };

  it('renders verified phone, email, address, hours, Google Maps link, and hides demo tax IDs across Contact & Footer', () => {
    render(
      <MemoryRouter>
        <CustomerContactSection restaurant={RESTAURANT} />
        <CustomerFooter brandName="Spice Courtyard" restaurant={RESTAURANT} />
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Online Reservation' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Contact Us' })).toBeInTheDocument();
    expect(screen.getByText('Hospitality Desk')).toBeInTheDocument();
    expect(
      screen.getByText(/I wanted to thank you for inviting me down for that amazing dinner/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Sam Jhonson')).toBeInTheDocument();
    expect(screen.getByAltText('Portrait of Sam Jhonson')).toBeInTheDocument();

    const phoneLinks = screen.getAllByRole('link', { name: /\+91 80 4123 5678/ });
    expect(phoneLinks.length).toBeGreaterThanOrEqual(3);
    expect(phoneLinks[0]).toHaveAttribute('href', 'tel:+918041235678');

    const emailLinks = screen.getAllByRole('link', { name: 'hello@spicecourtyard.in' });
    expect(emailLinks.length).toBeGreaterThanOrEqual(2);
    expect(emailLinks[0]).toHaveAttribute('href', 'mailto:hello@spicecourtyard.in');

    const mapLink = screen.getByRole('link', { name: /View on Google Maps/i });
    expect(mapLink.getAttribute('href')).toContain(
      encodeURIComponent('42 Indiranagar 100 Feet Road, Bengaluru 560038')
    );

    // Footer directory links match real routes and anchor IDs
    expect(screen.getByRole('link', { name: 'Signatures' })).toHaveAttribute('href', '/#featured');
    expect(screen.getByRole('link', { name: 'Staff Portal' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'Google Map' })).toHaveAttribute(
      'href',
      expect.stringContaining('google.com/maps')
    );

    expect(screen.getByText('Mon–Sun: 11:30 AM – 11:00 PM IST')).toBeInTheDocument();
    expect(screen.queryByText(/29AABCS1429B1Z5/)).not.toBeInTheDocument();
    expect(screen.queryByText(/11223344005566/)).not.toBeInTheDocument();
  });

  it('validates reservation fields and prepares honest email handoff on submission', () => {
    render(
      <MemoryRouter>
        <CustomerContactSection restaurant={RESTAURANT} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Book A Table' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter your name');

    fireEvent.change(screen.getByLabelText('Your Name'), { target: { value: 'Aarav Rao' } });
    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Book A Table' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please enter a valid contact phone number'
    );

    fireEvent.change(screen.getByLabelText('Phone Number'), { target: { value: '9876543210' } });
    fireEvent.change(screen.getByLabelText('Party Size'), { target: { value: '4 Persons' } });
    fireEvent.change(screen.getByLabelText('Reservation Date'), {
      target: { value: '2026-12-31' },
    });
    fireEvent.change(screen.getByLabelText('Preferred Time'), { target: { value: '08:00 pm' } });
    fireEvent.change(screen.getByLabelText(/Message/), {
      target: { value: 'Courtyard corner table' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Book A Table' }));

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Thank you, Aarav Rao');
    expect(status).toHaveTextContent('4 Persons');

    const sendMailLink = screen.getByRole('link', { name: 'Send Request via Email' });
    expect(sendMailLink.getAttribute('href')).toContain('mailto:hello@spicecourtyard.in');
    expect(sendMailLink.getAttribute('href')).toContain('Courtyard%20corner%20table');

    fireEvent.click(screen.getByRole('button', { name: 'Edit Inquiry' }));
    expect(screen.getByLabelText('Your Name')).toHaveValue('Aarav Rao');
  });

  it('validates footer hospitality email connect input cleanly', () => {
    render(
      <MemoryRouter>
        <CustomerFooter brandName="Spice Courtyard" restaurant={RESTAURANT} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(screen.getByRole('status')).toHaveTextContent('Please enter a valid email address.');

    fireEvent.change(screen.getByLabelText('Your email'), {
      target: { value: 'guest@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Ready to write our desk at hello@spicecourtyard.in from guest@example.com.'
    );
    expect(screen.getByRole('link', { name: /Open Email Client/i })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:hello@spicecourtyard.in')
    );
  });
});
