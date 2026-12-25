-- Room key flag on guests.

alter table `guests`
  add column if not exists `key_status` varchar(8) not null default 'none'
    check (`key_status` in ('none', 'issued', 'returned'));
