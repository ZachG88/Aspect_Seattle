-- Address search reads every address with the typed house number.
CREATE INDEX source_record_address_number_idx
    ON source_record ((attributes ->> 'number'))
    WHERE dataset_key = 'addresses';
